import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { listModels, makeProfile, Profile } from './client';
import { render } from './render';
import { NativeSession } from './native';
import { ConversationBusy } from './conversations';
import { Change, Entry, Library, readLibrary, sameEntry, updateLibrary } from './library';

type Action = Change
  | { type: 'models'; profile: Profile; id?: string; forget: boolean }
  | { type: 'nativeStart'; ids: string[] }
  | { type: 'nativeStop' }
  | { type: 'history' }
  | { type: 'ready' };

class GatewayController implements vscode.WebviewViewProvider {
  private panel?: vscode.WebviewPanel;
  private readonly views = new Set<vscode.Webview>();
  private requester?: vscode.Webview;
  private request?: AbortController;
  private busy?: Action['type'];
  private readonly native: NativeSession;
  private readonly status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 80);

  constructor(private context: vscode.ExtensionContext, private library: Library) {
    this.native = new NativeSession(context, () => this.updateNative());
    this.status.command = 'orbit.dashboard';
    this.status.name = '安眠曲 · API 网关';
    this.updateNative();
    this.status.show();
  }

  private post(type: string, data: unknown) {
    for (const web of this.views) void web.postMessage({ type, data });
  }

  private updateNative() {
    const state = this.native.state;
    const icon = state.stopping || state.starting ? 'loading~spin' : state.running ? 'radio-tower' : 'moon';
    this.status.text = `$(${icon}) 安眠曲${state.running ? (state.discovered ? ' · 已连接' : ' · 待连接') : ''}`;
    this.status.tooltip = `${state.info} · 点击管理 API`;
    this.post('native', state);
  }

  async startNative(ids?: string[]) {
    if (this.busy) throw new Error('请等待当前操作完成后启动。');
    if (this.native.state.running || this.native.state.starting || this.native.state.stopping) return this.dashboard();
    const { entries, active } = this.library;
    const selected = ids ?? (active ? [active] : []);
    const profiles = selected.map(id => {
      const profile = entries.find(item => item.id === id);
      if (!profile) throw new Error('模型配置已变更，请重新选择。');
      return profile;
    });
    if (!profiles.length) return this.dashboard();
    await this.native.start(profiles, () => this.checkCurrent(profiles));
  }

  async stopNative() {
    try { await this.native.switchBack(); }
    catch (error) {
      const message = error instanceof Error ? error.message : this.native.state.info;
      this.post('error', message);
      if (error instanceof ConversationBusy) {
        const force = await vscode.window.showWarningMessage(message,
          { modal: true, detail: '强制关闭会中断正在进行的任务，最后一轮可能未保存。' }, '强制关闭');
        if (force === '强制关闭') await this.native.stop().catch(() => vscode.window.showErrorMessage(this.native.state.info));
        return;
      }
      void vscode.window.showWarningMessage(message);
    }
  }

  async history() {
    try { await this.native.pickConversation(); }
    catch { void vscode.window.showWarningMessage('无法打开原生会话，请检查反重力面板是否已就绪。'); }
  }

  async restore() {
    try { await this.native.restore(); }
    catch { void vscode.window.showWarningMessage('安眠曲未能恢复工作区设置，请检查 antigravity.serverUrl。'); }
  }

  onBackendChange() { return this.native.onBackendChange(); }

  resolveWebviewView(view: vscode.WebviewView) { this.bind(view); }

  dashboard() {
    if (this.panel) return this.panel.reveal();
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    const panel = vscode.window.createWebviewPanel('orbit.dashboard', '安眠曲 · API 网关', vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media]
    });
    this.panel = panel;
    panel.iconPath = vscode.Uri.joinPath(media, 'moon.svg');
    this.bind(panel);
  }

  private bind(view: vscode.WebviewView | vscode.WebviewPanel) {
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    const web = view.webview;
    this.views.add(web);
    web.options = { enableScripts: true, localResourceRoots: [media] };
    const listener = web.onDidReceiveMessage((action: Action) => this.handle(action, web));
    view.onDidDispose(() => {
      listener.dispose();
      this.views.delete(web);
      if (view === this.panel) this.panel = undefined;
      if (web === this.requester) this.request?.abort();
    });
    web.html = render(web, media, randomBytes(18).toString('hex'));
  }

  private sync(library = this.library, target?: vscode.Webview) {
    this.library = library;
    const profiles = library.entries.map(({ id, base, model, key }) => ({ id, base, model, hasKey: !!key }));
    const data = { active: library.active, profiles };
    if (target) void target.postMessage({ type: 'state', data });
    else this.post('state', data);
  }

  private async checkCurrent(profiles: Entry[]) {
    const latest = await readLibrary(this.context);
    if (profiles.some(p => !sameEntry(p, latest.entries.find(item => item.id === p.id)))) {
      this.sync(latest);
      throw new Error('其他窗口已修改或删除此模型，已刷新配置，请确认后重试。');
    }
  }

  private async handle(action: Action, web: vscode.Webview) {
    if (action.type === 'ready') {
      this.sync(this.library, web);
      void web.postMessage({ type: 'native', data: this.native.state });
      void web.postMessage({ type: 'busy', data: this.busy });
      return;
    }
    if (action.type === 'nativeStop') return this.stopNative();
    if (action.type === 'history') return this.history();
    if (action.type === 'nativeStart') {
      try { await this.startNative(action.ids); }
      catch (error) { this.post('error', error instanceof Error ? error.message : '启动失败'); }
      return;
    }
    if (this.busy || !['save', 'remove', 'select', 'models'].includes(action.type)) return;
    let timeout: NodeJS.Timeout | undefined;
    let expired = false;
    this.busy = action.type;
    for (const target of this.views) {
      void target.postMessage({ type: 'busy', data: target === web ? this.busy : 'other' });
    }
    try {
      const entry = this.library.entries.find(p => p.id === action.id);
      if (action.id && !entry) throw new Error('配置已变更，请重新选择模型。');
      if (this.native.state.running || this.native.state.starting || this.native.state.stopping) throw new Error('请先关闭自定义 API 再修改配置。');
      if (action.type === 'models') {
        this.requester = web;
        this.request = new AbortController();
        if (entry) await this.checkCurrent([entry]);
        const draft = makeProfile(entry, { ...action.profile, model: 'list' }, action.forget);
        timeout = setTimeout(() => { expired = true; this.request?.abort(); }, 20000);
        const start = Date.now();
        const ids = await listModels(draft, this.request.signal);
        void web.postMessage({ type: 'models', data: { ids, elapsed: Date.now() - start } });
      } else {
        const result = await updateLibrary(this.context, action, entry);
        this.sync(result.library);
        if (result.conflict) throw new Error('其他窗口已修改或删除此模型，本次未覆盖，已刷新配置。');
      }
    } catch (error) {
      let message = '请求失败，请检查网络和 Base URL。';
      if (this.request?.signal.aborted) message = expired ? '请求超时，请重试。' : '已停止。';
      else if (error instanceof SyntaxError) message = '服务响应格式不兼容，请检查 Base URL。';
      else if (error instanceof Error && !(error instanceof TypeError)) message = error.message;
      this.post('error', message);
    } finally {
      clearTimeout(timeout);
      this.requester = undefined;
      this.request = undefined;
      this.busy = undefined;
      this.post('busy', null);
    }
  }

  dispose() { this.request?.abort(); this.panel?.dispose(); this.status.dispose(); return this.native.dispose(); }
}

let current: GatewayController | undefined;

export async function activate(context: vscode.ExtensionContext) {
  const controller = current = new GatewayController(context, await readLibrary(context));
  await controller.restore();
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('antigravity.serverUrl')) {
        void controller.onBackendChange().catch(() => vscode.window.showWarningMessage('请检查工作区 antigravity.serverUrl。'));
      }
    }),
    vscode.window.registerWebviewViewProvider('orbit.gateway', controller, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('orbit.dashboard', () => controller.dashboard()),
    vscode.commands.registerCommand('orbit.history', () => controller.history()),
    vscode.commands.registerCommand('orbit.nativeStart', async () => {
      try { await controller.startNative(); }
      catch (error) { void vscode.window.showErrorMessage(error instanceof Error ? error.message : '启动失败'); }
    }),
    vscode.commands.registerCommand('orbit.nativeStop', () => controller.stopNative())
  );
}

export async function deactivate() {
  const controller = current;
  current = undefined;
  await controller?.dispose();
}
