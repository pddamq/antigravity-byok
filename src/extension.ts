import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { chat, listModels, makeProfile, Message, Profile } from './client';
import { render } from './render';
import { NativeSession } from './native';
import { Change, Entry, Library, readLibrary, sameEntry, updateLibrary } from './library';

type Action = Change
  | { type: 'models'; profile: Profile; id?: string; forget: boolean }
  | { type: 'send'; text: string; id: string }
  | { type: 'nativeStart'; ids: string[] }
  | { type: 'nativeStop' }
  | { type: 'ready' | 'stop' | 'clear' | 'dashboard' | 'chat' };

class ChatView implements vscode.WebviewViewProvider {
  private sidebar?: vscode.Webview;
  private panel?: vscode.WebviewPanel;
  private ready = false;
  private selection = '';
  private messages: Message[] = [];
  private request?: AbortController;
  private busy?: Action['type'];
  private stats = { requests: 0, completed: 0, firstMs: 0, tokens: 0, reports: 0 };

  private native: NativeSession;

  constructor(private context: vscode.ExtensionContext, private library: Library) {
    this.native = new NativeSession(context, () => this.updateNative());
  }

  private updateNative() {
    void this.panel?.webview.postMessage({ type: 'native', data: this.native.state });
  }

  async startNative(ids?: string[]) {
    const { entries, active } = this.library;
    const selected = ids || (active ? [active] : []);
    const profiles = selected.map(id => {
      const profile = entries.find(item => item.id === id);
      if (!profile) throw new Error('模型配置已变更，请重新选择。');
      return profile;
    });
    if (!profiles.length) { this.dashboard(); return; }
    if (this.busy) throw new Error('请等待当前操作完成后启动。');
    await this.native.start(profiles, () => this.checkCurrent(profiles));
  }

  stopNative() { this.native.stop(); }

  private bind(view: vscode.WebviewPanel | vscode.WebviewView, dashboard: boolean) {
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    const web = view.webview;
    web.options = { enableScripts: true, localResourceRoots: [media] };
    const listener = web.onDidReceiveMessage((action: Action) => this.handle(action, web));
    view.onDidDispose(() => {
      listener.dispose();
      if (dashboard) this.panel = undefined;
      else { this.ready = false; this.sidebar = undefined; }
      if (this.busy === (dashboard ? 'models' : 'send')) this.request?.abort();
    });
    web.html = render(web, media, randomBytes(18).toString('hex'), dashboard);
  }

  resolveWebviewView(view: vscode.WebviewView) {
    this.sidebar = view.webview;
    this.bind(view, false);
  }

  dashboard() {
    if (this.panel) return this.panel.reveal();
    this.panel = vscode.window.createWebviewPanel('orbit.dashboard', '安眠曲 · 控制台', vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true
    });
    this.panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, 'media', 'moon.svg');
    this.bind(this.panel, true);
  }

  async open(selection = '') {
    if (selection) this.selection = selection;
    await vscode.commands.executeCommand('orbit.chat.focus');
    this.insertSelection();
  }

  private insertSelection() {
    if (!this.ready || !this.selection) return;
    this.sidebar?.postMessage({ type: 'selection', data: this.selection });
    this.selection = '';
  }

  private broadcast(type: string, data?: unknown) {
    for (const web of [this.sidebar, this.panel?.webview]) web?.postMessage({ type, data });
  }

  private sync(web?: vscode.Webview) {
    const { active, entries } = this.library;
    const profiles = entries.map(({ id, base, model, key }) => ({ id, base, model, hasKey: !!key }));
    const targets = web ? [web] : [this.sidebar, this.panel?.webview];
    for (const target of targets) {
      target?.postMessage({ type: 'state', data: { active, profiles, stats: this.stats,
        messages: target === this.sidebar ? this.messages : undefined } });
    }
  }

  private applyLibrary(next: Library) {
    const current = (lib: Library) => lib.entries.find(item => item.id === lib.active);
    const before = current(this.library), after = current(next);
    if (!sameEntry(before, after)) this.messages = [];
    this.library = next;
    this.sync();
  }

  private async checkCurrent(profiles: Entry[]) {
    const latest = await readLibrary(this.context);
    if (profiles.some(p => !sameEntry(p, latest.entries.find(item => item.id === p.id)))) {
      this.applyLibrary(latest);
      throw new Error('其他窗口已修改或删除此模型，已刷新配置，请确认后重试。');
    }
  }

  private async handle(action: Action, web: vscode.Webview) {
    if (action.type === 'ready') {
      this.sync(web);
      if (web === this.panel?.webview) this.updateNative();
      web.postMessage({ type: 'busy', data: this.busy });
      if (web === this.sidebar) { this.ready = true; this.insertSelection(); }
      return;
    }
    if (action.type === 'dashboard') return this.dashboard();
    if (action.type === 'chat') return this.open();
    if (action.type === 'nativeStart' || action.type === 'nativeStop') {
      if (web !== this.panel?.webview) return;
      if (action.type === 'nativeStop') return this.stopNative();
      try { await this.startNative(action.ids); }
      catch (error) { web.postMessage({ type: 'error', data: error instanceof Error ? error.message : '启动失败' }); }
      return;
    }
    if (action.type === 'stop') {
      if (this.busy === 'send' && web === this.sidebar) this.request?.abort();
      return;
    }
    if (this.busy) return;
    if (action.type === 'clear') {
      this.messages = [];
      this.sync(web);
      return;
    }
    let timeout: NodeJS.Timeout | undefined;
    let expired = false;
    const { entries, active } = this.library;
    this.busy = action.type;
    this.broadcast('busy', this.busy);
    try {
      const id = 'id' in action ? action.id : undefined;
      const entry = entries.find(p => p.id === id);
      if (id && !entry) throw new Error('配置已变更，请重新选择模型。');
      if ((action.type === 'save' || action.type === 'remove') && (this.native.state.running || this.native.state.starting)) {
        throw new Error('请先停止原生网关，再修改已保存的配置。');
      }
      if (action.type === 'remove' || action.type === 'select' || action.type === 'save') {
        const result = await updateLibrary(this.context, action, entry);
        this.applyLibrary(result.library);
        if (result.conflict) throw new Error('其他窗口已修改或删除此模型，本次未覆盖，已刷新配置。');
      } else if (action.type === 'models') {
        this.request = new AbortController();
        if (entry) await this.checkCurrent([entry]);
        const draft = makeProfile(entry, { ...action.profile, model: 'list' }, action.forget);
        timeout = setTimeout(() => { expired = true; this.request?.abort(); }, 20000);
        const start = Date.now();
        const ids = await listModels(draft, this.request.signal);
        web.postMessage({ type: 'models', data: { ids, elapsed: Date.now() - start } });
      } else if (action.type === 'send' && web === this.sidebar && action.text.trim()) {
        if (!entry || id !== active) throw new Error('模型已切换，请确认后重试。');
        this.request = new AbortController();
        await this.checkCurrent([entry]);
        timeout = setTimeout(() => { expired = true; this.request?.abort(); }, 180000);
        const question: Message = { role: 'user', content: action.text.trim() };
        const start = Date.now();
        let answer = '', first = 0, usage: number | undefined;
        this.stats.requests++;
        await chat(entry, [...this.messages.slice(-24), question], this.request.signal, text => {
          if (!answer) first = Date.now() - start;
          answer += text;
          web.postMessage({ type: 'token', data: text });
        }, tokens => { usage = tokens; });
        if (!this.request.signal.aborted) {
          this.messages.push(question, { role: 'assistant', content: answer });
          this.stats.completed++;
          this.stats.firstMs += first;
          if (usage !== undefined) { this.stats.tokens += usage; this.stats.reports++; }
        }
      }
    } catch (error) {
      let message = '请求失败，请检查网络和 Base URL。';
      if (this.request?.signal.aborted) message = expired ? '请求超时，请重试。' : '已停止。';
      else if (error instanceof SyntaxError) message = '服务响应格式不兼容，请检查 Base URL。';
      else if (error instanceof Error && !(error instanceof TypeError)) message = error.message;
      web.postMessage({ type: 'error', data: message });
    } finally {
      clearTimeout(timeout);
      this.request = undefined;
      this.busy = undefined;
      this.broadcast('busy', null);
      if (action.type === 'send') this.panel?.webview.postMessage({ type: 'stats', data: this.stats });
    }
  }

  dispose() { this.native.dispose(); this.request?.abort(); this.panel?.dispose(); }
}

export async function activate(context: vscode.ExtensionContext) {
  const provider = new ChatView(context, await readLibrary(context));
  context.subscriptions.push(provider,
    vscode.window.registerWebviewViewProvider('orbit.chat', provider, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('orbit.open', () => provider.open()),
    vscode.commands.registerCommand('orbit.dashboard', () => provider.dashboard()),
    vscode.commands.registerCommand('orbit.nativeStart', async () => {
      try { await provider.startNative(); }
      catch (error) { void vscode.window.showErrorMessage(error instanceof Error ? error.message : '启动失败'); }
    }),
    vscode.commands.registerCommand('orbit.nativeStop', () => provider.stopNative()),
    vscode.commands.registerCommand('orbit.askSelection', () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.selection.isEmpty) return vscode.window.showInformationMessage('请先在编辑器里选择代码。');
      return provider.open('```' + editor.document.languageId + '\n' + editor.document.getText(editor.selection) + '\n```\n');
    })
  );
}
