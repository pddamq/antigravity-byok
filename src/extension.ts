import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { listModels, makeProfile, Profile } from './client';
import { render } from './render';
import { NativeSession } from './native';
import { Change, Entry, Library, readLibrary, sameEntry, updateLibrary } from './library';

type Action = Change
  | { type: 'models'; profile: Profile; id?: string; forget: boolean }
  | { type: 'nativeStart'; ids: string[] }
  | { type: 'nativeStop' }
  | { type: 'ready' };

class GatewayController {
  private panel?: vscode.WebviewPanel;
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
    void this.panel?.webview.postMessage({ type, data });
  }

  private updateNative() {
    const state = this.native.state;
    const icon = state.starting ? 'loading~spin' : state.running ? 'radio-tower' : 'moon';
    this.status.text = `$(${icon}) 安眠曲${state.running ? ' · 已启动' : ''}`;
    this.status.tooltip = `${state.info} · 点击管理 API`;
    this.post('native', state);
  }

  async startNative(ids?: string[]) {
    if (this.busy) throw new Error('请等待当前操作完成后启动。');
    if (this.native.state.running || this.native.state.starting) return this.dashboard();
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

  stopNative() { this.native.stop(); }

  dashboard() {
    if (this.panel) return this.panel.reveal();
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    const panel = vscode.window.createWebviewPanel('orbit.dashboard', '安眠曲 · API 网关', vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media]
    });
    this.panel = panel;
    panel.iconPath = vscode.Uri.joinPath(media, 'moon.svg');
    const listener = panel.webview.onDidReceiveMessage((action: Action) => this.handle(action));
    panel.onDidDispose(() => {
      listener.dispose();
      this.panel = undefined;
      this.request?.abort();
    });
    panel.webview.html = render(panel.webview, media, randomBytes(18).toString('hex'));
  }

  private sync(library = this.library) {
    this.library = library;
    const profiles = library.entries.map(({ id, base, model, key }) => ({ id, base, model, hasKey: !!key }));
    this.post('state', { active: library.active, profiles });
  }

  private async checkCurrent(profiles: Entry[]) {
    const latest = await readLibrary(this.context);
    if (profiles.some(p => !sameEntry(p, latest.entries.find(item => item.id === p.id)))) {
      this.sync(latest);
      throw new Error('其他窗口已修改或删除此模型，已刷新配置，请确认后重试。');
    }
  }

  private async handle(action: Action) {
    if (action.type === 'ready') {
      this.sync();
      this.updateNative();
      this.post('busy', this.busy);
      return;
    }
    if (action.type === 'nativeStop') return this.stopNative();
    if (action.type === 'nativeStart') {
      try { await this.startNative(action.ids); }
      catch (error) { this.post('error', error instanceof Error ? error.message : '启动失败'); }
      return;
    }
    if (this.busy || !['save', 'remove', 'select', 'models'].includes(action.type)) return;
    let timeout: NodeJS.Timeout | undefined;
    let expired = false;
    this.busy = action.type;
    this.post('busy', this.busy);
    try {
      const entry = this.library.entries.find(p => p.id === action.id);
      if (action.id && !entry) throw new Error('配置已变更，请重新选择模型。');
      if (this.native.state.running || this.native.state.starting) throw new Error('请先停止网关再修改配置。');
      if (action.type === 'models') {
        this.request = new AbortController();
        if (entry) await this.checkCurrent([entry]);
        const draft = makeProfile(entry, { ...action.profile, model: 'list' }, action.forget);
        timeout = setTimeout(() => { expired = true; this.request?.abort(); }, 20000);
        const start = Date.now();
        const ids = await listModels(draft, this.request.signal);
        this.post('models', { ids, elapsed: Date.now() - start });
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
      this.request = undefined;
      this.busy = undefined;
      this.post('busy', null);
    }
  }

  dispose() { this.native.dispose(); this.request?.abort(); this.panel?.dispose(); this.status.dispose(); }
}

export async function activate(context: vscode.ExtensionContext) {
  const controller = new GatewayController(context, await readLibrary(context));
  context.subscriptions.push(controller,
    vscode.commands.registerCommand('orbit.dashboard', () => controller.dashboard()),
    vscode.commands.registerCommand('orbit.nativeStart', async () => {
      try { await controller.startNative(); }
      catch (error) { void vscode.window.showErrorMessage(error instanceof Error ? error.message : '启动失败'); }
    }),
    vscode.commands.registerCommand('orbit.nativeStop', () => controller.stopNative())
  );
}
