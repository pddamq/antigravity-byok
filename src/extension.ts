import * as vscode from 'vscode';
import { randomBytes, randomUUID } from 'node:crypto';
import { chat, listModels, makeProfile, Message, Profile } from './client';
import { render } from './render';

// Keep the original extension and secret IDs so an upgrade can read the single-profile format.
const storageId = 'orbit.profile.v1';
type Entry = Profile & { id: string };
type Library = { entries: Entry[]; active?: string };
type Action = { type: 'save' | 'models'; profile: Profile; id?: string; forget: boolean }
  | { type: 'select' | 'remove'; id: string }
  | { type: 'send'; text: string; id: string }
  | { type: 'ready' | 'stop' | 'clear' | 'dashboard' | 'chat' };

function load(saved?: string): Library {
  if (!saved) return { entries: [] };
  const data = JSON.parse(saved);
  if (Array.isArray(data.entries)) return data;
  const id = randomUUID();
  return { entries: [{ ...makeProfile(undefined, data, false), id }], active: id };
}

class ChatView implements vscode.WebviewViewProvider {
  private sidebar?: vscode.Webview;
  private panel?: vscode.WebviewPanel;
  private ready = false;
  private selection = '';
  private messages: Message[] = [];
  private request?: AbortController;
  private busy?: Action['type'];
  private stats = { requests: 0, completed: 0, firstMs: 0, tokens: 0, reports: 0 };

  constructor(private context: vscode.ExtensionContext, private library: Library) {}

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

  private async persist(next: Library) {
    await this.context.secrets.store(storageId, JSON.stringify(next));
    const current = (lib: Library) => lib.entries.find(item => item.id === lib.active);
    const before = current(this.library), after = current(next);
    if (before?.id !== after?.id || before?.model !== after?.model || before?.base !== after?.base || before?.key !== after?.key) {
      this.messages = [];
    }
    this.library = next;
    this.sync();
  }

  private async handle(action: Action, web: vscode.Webview) {
    if (action.type === 'ready') {
      this.sync(web);
      web.postMessage({ type: 'busy', data: this.busy });
      if (web === this.sidebar) { this.ready = true; this.insertSelection(); }
      return;
    }
    if (action.type === 'dashboard') return this.dashboard();
    if (action.type === 'chat') return this.open();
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
      if (action.type === 'remove' && entry) {
        const rest = entries.filter(p => p !== entry);
        await this.persist({ entries: rest, active: active === id ? rest[0]?.id : active });
      } else if (action.type === 'select' && entry) {
        await this.persist({ entries, active: entry.id });
      } else if (action.type === 'save' || action.type === 'models') {
        const draft = makeProfile(entry, action.type === 'models' ? { ...action.profile, model: 'list' } : action.profile, action.forget);
        if (action.type === 'save') {
          const next = { ...draft, id: entry?.id ?? randomUUID() };
          const updated = entry ? entries.map(p => p === entry ? next : p) : [...entries, next];
          await this.persist({ entries: updated, active: next.id });
        } else {
          this.request = new AbortController();
          timeout = setTimeout(() => { expired = true; this.request?.abort(); }, 20000);
          const start = Date.now();
          const ids = await listModels(draft, this.request.signal);
          web.postMessage({ type: 'models', data: { ids, elapsed: Date.now() - start } });
        }
      } else if (action.type === 'send' && web === this.sidebar && action.text.trim()) {
        if (!entry || id !== active) throw new Error('模型已切换，请确认后重试。');
        this.request = new AbortController();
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

  dispose() { this.request?.abort(); this.panel?.dispose(); }
}

export async function activate(context: vscode.ExtensionContext) {
  const provider = new ChatView(context, load(await context.secrets.get(storageId)));
  context.subscriptions.push(provider,
    vscode.window.registerWebviewViewProvider('orbit.chat', provider, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('orbit.open', () => provider.open()),
    vscode.commands.registerCommand('orbit.dashboard', () => provider.dashboard()),
    vscode.commands.registerCommand('orbit.askSelection', () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.selection.isEmpty) return vscode.window.showInformationMessage('请先在编辑器里选择代码。');
      return provider.open('```' + editor.document.languageId + '\n' + editor.document.getText(editor.selection) + '\n```\n');
    })
  );
}
