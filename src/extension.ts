import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { listModels, makeProfile, Profile } from './client';
import { render } from './render';
import { NativeSession } from './native';
import { ConversationBusy } from './conversations';
import { Change, Entry, Library, readLibrary, sameEntry, updateLibrary } from './library';
import { Capability, ProbeCache, probeModel } from './probe';
import { UpdateChecker } from './updates';

type Action = Change
  | { type: 'models'; profile: Profile; id?: string; forget: boolean }
  | { type: 'nativeStart'; ids: string[] }
  | { type: 'nativeStop' }
  | { type: 'recoverOfficial' }
  | { type: 'probe'; id: string }
  | { type: 'cancelProbe' }
  | { type: 'history' }
  | { type: 'checkUpdate' }
  | { type: 'releases' }
  | { type: 'downloadUpdate' }
  | { type: 'autoUpdate'; enabled: boolean }
  | { type: 'ready' };

class GatewayController implements vscode.WebviewViewProvider {
  private panel?: vscode.WebviewPanel;
  private readonly views = new Set<vscode.Webview>();
  private requester?: vscode.Webview;
  private request?: AbortController;
  private busy?: Action['type'];
  private readonly native: NativeSession;
  private readonly updates: UpdateChecker;
  private readonly cache: ProbeCache;
  private readonly results = new Map<string, Capability>();
  private probing?: string;
  private readonly status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 80);

  constructor(private context: vscode.ExtensionContext, private library: Library) {
    this.updates = new UpdateChecker(context.extension.packageJSON.version, context.globalState,
      () => this.post('update', this.updates.state), version => {
        void vscode.window.showInformationMessage(`安眠曲 v${version} 已发布。`, '查看发布页').then(action => {
          if (action === '查看发布页') void this.openRelease(false);
        });
      });
    this.cache = new ProbeCache(context.secrets);
    this.native = new NativeSession(context, () => this.updateNative());
    this.status.command = 'orbit.dashboard';
    this.status.name = '安眠曲 · API 网关';
    this.updateNative();
    this.status.show();
  }

  private post(type: string, data: unknown) {
    for (const web of this.views) void web.postMessage({ type, data });
  }

  private async openRelease(download: boolean) {
    const url = download ? this.updates.download : this.updates.page;
    if (!url) return;
    try {
      if (await vscode.env.openExternal(vscode.Uri.parse(url))) return;
    } catch { /* The operating system may not have a URL handler. */ }
    void vscode.window.showWarningMessage('无法打开 GitHub 链接，请检查默认浏览器。');
  }

  private updateNative() {
    const state = this.native.state;
    const icon = state.stopping || state.starting ? 'loading~spin' : state.running ? 'radio-tower' : 'moon';
    this.status.text = `$(${icon}) 安眠曲${state.running ? (state.discovered ? ' · 已连接' : ' · 待连接') : ''}`;
    this.status.tooltip = `${state.info} · 点击管理 API`;
    this.post('native', state);
  }

  async startNative(ids?: string[]) {
    if (this.busy || this.probing) throw new Error('请等待当前操作完成后启动。');
    if (this.native.state.running || this.native.state.starting || this.native.state.stopping) return this.dashboard();
    const { entries, active } = this.library;
    const selected = ids ?? (active ? [active] : []);
    const profiles = selected.map(id => {
      const profile = entries.find(item => item.id === id);
      if (!profile) throw new Error('模型配置已变更，请重新选择。');
      return profile;
    });
    if (!profiles.length) return this.dashboard();
    if (new Set(profiles.map(p => p.model)).size !== profiles.length) throw new Error('同名模型只能选一个渠道。');
    await this.native.start(profiles, () => this.checkCurrent(profiles),
      (detail, signal) => this.preflight(profiles, detail, signal));
  }

  private async refreshResults(profiles: Entry[]) {
    await Promise.all(profiles.map(async entry => {
      const result = await this.cache.get(entry);
      if (result) this.results.set(entry.id, result);
      else this.results.delete(entry.id);
    }));
  }

  private publishProbes() {
    this.post('probes', { results: Object.fromEntries(this.results), probing: this.probing });
  }

  private async probe(entry: Entry, signal: AbortSignal) {
    this.probing = entry.id;
    this.publishProbes();
    try {
      await this.checkCurrent([entry]);
      signal.throwIfAborted();
      const result = await probeModel(entry, signal);
      signal.throwIfAborted();
      this.results.set(entry.id, result);
      await this.cache.put(entry, result);
    } finally {
      this.probing = undefined;
      this.publishProbes();
    }
  }

  private async preflight(profiles: Entry[], detail: string, signal: AbortSignal) {
    await this.checkCurrent(profiles);
    await this.refreshResults(profiles);
    if (signal.aborted) return false;
    this.publishProbes();
    const pending = profiles.filter(p => !this.results.has(p.id));
    if (pending.length) {
      const action = await vscode.window.showInformationMessage('启用前检测 Function Calling？', {
        modal: true, detail: `${pending.length} 个模型未检测或结果已过期。每个模型最多发两次可能计费的模拟请求，不发送项目和对话。通过后自动启用。\n\n${detail}`
      }, '检测并启用', '跳过检测并启用');
      if (signal.aborted || !action) return false;
      if (action === '检测并启用') {
        for (const entry of pending) {
          signal.throwIfAborted();
          await this.probe(entry, signal);
        }
      } else if (action !== '跳过检测并启用') return false;
    }
    if (signal.aborted) return false;
    const warnings = profiles.flatMap(entry => {
      const result = this.results.get(entry.id);
      return result && result.status !== 'agent' ? [`${entry.model}：${result.detail}`] : [];
    });
    if (warnings.length) {
      const action = await vscode.window.showWarningMessage('部分模型未通过 Agent 能力验证', {
        modal: true, detail: `${warnings.join('\n')}\n\n建议取消并更换模型或重新检测。\n\n${detail}`
      }, '仍然启用');
      return action === '仍然启用';
    }
    if (pending.length) return true;
    return (await vscode.window.showInformationMessage('在当前工作区启用自定义 API？', { modal: true, detail }, '启用')) === '启用';
  }

  async stopNative(recover = false) {
    try { await this.native.switchBack(recover); }
    catch (error) {
      const message = error instanceof Error ? error.message : this.native.state.info;
      this.post('error', message);
      if (error instanceof ConversationBusy) {
        if (recover || !this.native.state.running) {
          void vscode.window.showWarningMessage(message);
          return;
        }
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
    await this.refreshResults(this.library.entries);
    try { await this.native.afterActivation(); }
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
    for (const entry of this.library.entries) {
      if (!sameEntry(entry, library.entries.find(p => p.id === entry.id))) this.results.delete(entry.id);
    }
    this.library = library;
    const profiles = library.entries.map(({ id, base, model, key, protocol = 'chat', maxOutputTokens }) =>
      ({ id, base, model, protocol, maxOutputTokens, hasKey: !!key }));
    const data = { active: library.active, profiles, results: Object.fromEntries(this.results), probing: this.probing };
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
      void web.postMessage({ type: 'update', data: this.updates.state });
      void web.postMessage({ type: 'native', data: this.native.state });
      void web.postMessage({ type: 'busy', data: this.busy });
      return;
    }
    if (action.type === 'checkUpdate') return this.updates.check();
    if (action.type === 'releases' || action.type === 'downloadUpdate') return this.openRelease(action.type === 'downloadUpdate');
    if (action.type === 'autoUpdate') {
      try { await this.updates.setAuto(action.enabled === true); }
      catch { this.post('update', { ...this.updates.state, message: '无法保存自动检查设置。', error: true }); }
      return;
    }
    if (action.type === 'nativeStop') return this.stopNative();
    if (action.type === 'recoverOfficial') return this.stopNative(true);
    if (action.type === 'cancelProbe') {
      if (this.busy === 'probe') this.request?.abort();
      else if (this.probing && this.native.state.starting) await this.stopNative();
      return;
    }
    if (action.type === 'history') return this.history();
    if (action.type === 'nativeStart') {
      try { await this.startNative(action.ids); }
      catch (error) { this.post('error', error instanceof Error ? error.message : '启动失败'); }
      return;
    }
    if (this.busy || this.probing || !['save', 'remove', 'select', 'models', 'probe'].includes(action.type)) return;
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
      if (action.type === 'probe') {
        if (!entry || !vscode.workspace.isTrusted || vscode.env.remoteName) throw new Error('请在可信的本机工作区检测已保存的模型。');
        this.requester = web;
        this.request = new AbortController();
        const signal = this.request.signal;
        const accept = await vscode.window.showInformationMessage('检测 Agent 工具调用能力？', {
          modal: true, detail: `${entry.model} → ${entry.base}\n最多发送两次可能计费的模拟请求。不发送项目或对话，不执行真实工具。`
        }, '开始检测');
        if (accept === '开始检测' && !signal.aborted) await this.probe(entry, signal);
      } else if (action.type === 'models') {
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
        if (entry && !sameEntry(entry, result.library.entries.find(p => p.id === entry.id))) {
          await this.cache.remove(entry).catch(() => {});
        }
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

  dispose() {
    this.updates.dispose();
    this.request?.abort();
    this.panel?.dispose();
    this.status.dispose();
    return this.native.dispose();
  }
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
