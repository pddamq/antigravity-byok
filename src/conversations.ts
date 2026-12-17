import * as vscode from 'vscode';
import type { DatabaseSync } from 'node:sqlite';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const bookmark = 'lullaby.lastConversation';
const reloadKey = 'lullaby.resumeAfterBackendReload';
type Conversation = { id: string; busy: boolean; title: string; modified: string };
export class ConversationBusy extends Error {}

// The IDE does not expose a current-conversation getter. Treat schema changes,
// unavailable node:sqlite and locked databases as unavailable, never as a new chat.
function readOnly<T>(file: string, query: (db: DatabaseSync) => T): T | undefined {
  try {
    const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
    const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
    try { return query(db); } finally { db.close(); }
  } catch { return undefined; }
}

function normalize(folder: string) {
  const path = resolve(folder);
  return process.platform === 'win32' ? path.toLowerCase() : path;
}

export function workspaceHistory(file: string, folders: string[], titles = false) {
  const roots = new Set(folders.map(normalize));
  if (!roots.size) return [];
  return readOnly(file, db => {
    const rows = db.prepare(`SELECT conversation_id, workspace_uris, status, not_fully_idle,
      last_modified_time FROM conversation_summaries
      WHERE nesting_depth=0 AND parent_conversation_id='' AND killed=0 AND app_data_dir='antigravity'
      ORDER BY last_modified_time DESC`).all();
    const title = titles ? db.prepare('SELECT title FROM conversation_summaries WHERE conversation_id=?') : undefined;
    const entries: Conversation[] = [];
    for (const row of rows) {
      const id = String(row.conversation_id);
      if (!uuid.test(id)) continue;
      try {
        const uris = JSON.parse(String(row.workspace_uris));
        if (!Array.isArray(uris) || !uris.length || !uris.every(uri => typeof uri === 'string' && roots.has(normalize(fileURLToPath(uri))))) continue;
      } catch { continue; }
      entries.push({ id, title: String(title?.get(id)?.title || '').trim(), modified: String(row.last_modified_time),
        busy: !!row.not_fully_idle || row.status === 'CASCADE_RUN_STATUS_RUNNING' });
    }
    return entries;
  });
}

export class Conversations {
  constructor(private context: vscode.ExtensionContext) {}

  private history(titles = false) {
    const folders = vscode.workspace.workspaceFolders || [];
    if (!vscode.workspace.isTrusted || vscode.env.remoteName || folders.some(f => f.uri.scheme !== 'file')) return [];
    return workspaceHistory(join(homedir(), '.gemini', 'antigravity', 'conversation_summaries.db'),
      folders.map(f => f.uri.fsPath), titles);
  }

  private cursor() {
    const storage = this.context.storageUri;
    if (storage?.scheme !== 'file') return;
    return readOnly(join(dirname(storage.fsPath), 'state.vscdb'), db => {
      const row = db.prepare(`SELECT json_extract(value,'$.lastConversationId') AS id FROM ItemTable
        WHERE key='google.google-antigravity'`).get();
      return typeof row?.id === 'string' && uuid.test(row.id) ? row.id : undefined;
    });
  }

  async capture() {
    const id = this.cursor();
    const entries = this.history();
    if (entries?.some(item => item.busy)) throw new ConversationBusy('当前工作区仍有 Agent 任务，请等待完成或先在原生面板停止任务。');
    if (!id || !entries?.some(item => item.id === id)) return;
    await this.context.workspaceState.update(bookmark, id);
    return id;
  }

  async armResume(id?: string) {
    await this.context.workspaceState.update(reloadKey, id ? { id, at: Date.now() } : undefined);
  }

  async takeResume() {
    const item = this.context.workspaceState.get<{ id: string; at: number }>(reloadKey);
    if (!item) return;
    await this.context.workspaceState.update(reloadKey, undefined);
    // Old 0.8.2 markers were bare strings. Never force an old conversation open.
    const age = Date.now() - item.at;
    if (!(age >= 0 && age < 120000) || !uuid.test(item.id)) return;
    if (this.history()?.some(entry => entry.id === item.id && !entry.busy)) return item.id;
  }

  async resume(id: string, signal: AbortSignal) {
    // The configuration event recreates the iframe asynchronously. Do not send
    // the command to its outgoing instance or override a subsequent user choice.
    await delay(700, undefined, { signal });
    for (let attempt = 0; attempt < 3; attempt++) {
      const active = this.cursor();
      if (signal.aborted || (active && active !== id)) return;
      try {
        // Native openConversation itself awaits mainView.ready. A hung iframe
        // never resolves it; don't pile more commands on top of that view.
        const timeout = new AbortController();
        try {
          const opened = await Promise.race([
            Promise.resolve(vscode.commands.executeCommand('antigravity.openConversation', id)).then(() => true),
            delay(12000, false, { signal: AbortSignal.any([signal, timeout.signal]) })
          ]);
          if (!opened && !signal.aborted) {
            void vscode.window.showWarningMessage('反重力面板长时间未就绪，请点击安眠曲「恢复官方服务」。');
          }
        } finally { timeout.abort(); }
        return;
      } catch {
        await delay(500, undefined, { signal });
      }
    }
    if (!signal.aborted) void vscode.window.showWarningMessage('未能自动打开原对话，请在安眠曲中点「找回对话」。');
  }

  async pick() {
    const entries = this.history(true);
    if (!entries?.length) return vscode.commands.executeCommand('antigravity.searchConversations');
    const last = this.context.workspaceState.get<string>(bookmark);
    const items = entries.map(item => ({
      label: item.title || '未命名对话',
      description: `${item.id === last ? '上次切换 · ' : ''}${item.id.slice(0, 8)}`,
      detail: new Date(item.modified).toLocaleString(), id: item.id
    }));
    const picked = await vscode.window.showQuickPick(items, { title: '找回当前工作区的原生对话',
      placeHolder: '按标题或 ID 查找，打开后请确认当前模型', matchOnDescription: true });
    if (!picked) return;
    try { await vscode.commands.executeCommand('antigravity.openConversation', picked.id); }
    catch { await vscode.commands.executeCommand('antigravity.searchConversations'); }
  }
}
