const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const Module = require('node:module');

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'byok-cursor-'));
  t.after(() => rm(root, { recursive:true, force:true, maxRetries:3 }));
  const file = join(root, 'summary.db');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE conversation_summaries (conversation_id TEXT, workspace_uris TEXT,
    status TEXT, not_fully_idle INT, last_modified_time TEXT, title TEXT, nesting_depth INT,
    parent_conversation_id TEXT, killed INT, app_data_dir TEXT)`);
  const project = join(root, 'project 1');
  const insert = db.prepare(`INSERT INTO conversation_summaries VALUES(?,?,'IDLE',0,?,?,?,'',0,'antigravity')`);
  const uri = pathToFileURL(project).href.replace(/file:\/\/\/([A-Z]):/, 'file:///$1%3A');
  const first = randomUUID(), second = randomUUID();
  insert.run(first, JSON.stringify([uri]), '2026-01-01', 'selected', 0);
  insert.run(second, JSON.stringify([uri]), '2026-01-02', 'newer', 0);
  insert.run(randomUUID(), JSON.stringify([uri + '-other']), '2026-01-03', 'unrelated', 0);
  insert.run(randomUUID(), JSON.stringify([uri]), '2026-01-03', 'subtask', 1);
  insert.run(randomUUID(), 'malformed', '2026-01-03', 'invalid', 0);
  db.close();
  const cursor = new DatabaseSync(join(root,'state.vscdb'));
  cursor.exec('CREATE TABLE ItemTable (key TEXT, value TEXT)');
  cursor.prepare('INSERT INTO ItemTable VALUES(?,?)').run('google.google-antigravity', JSON.stringify({ lastConversationId:first }));
  cursor.close();
  const calls = [];
  const vscode = { commands: { executeCommand: async (...args) => calls.push(args) }, window: {} };
  const load = Module._load;
  t.mock.method(Module,'_load',function(name,...args){return name==='vscode'?vscode:load.call(this,name,...args);});
  delete require.cache[require.resolve('../out/conversations')];
  const { Conversations, workspaceHistory } = require('../out/conversations');
  const bookmarks = new Map();
  const history = new Conversations({ storageUri:{scheme:'file',fsPath:join(root,'extension')},
    workspaceState:{get:key=>bookmarks.get(key), update:async(k,v)=>bookmarks.set(k,v)} });
  t.mock.method(history,'history', titles=>workspaceHistory(file,[project],titles));
  return { history, first, second, bookmarks, calls, vscode, file };
}

test('bookmark the exact workspace cursor, not the newest thread; picker excludes other workspaces', async t => {
  const { history, first, second, bookmarks, calls, vscode } = await setup(t);
  assert.equal(await history.capture(), first);
  assert.deepEqual([...bookmarks.values()], [first]);
  vscode.window.showQuickPick = async items => {
    assert.deepEqual(items.map(i=>i.label), ['newer','selected']);
    assert.match(items[1].description, /上次切换/);
    return items[0];
  };
  await history.pick();
  assert.deepEqual(calls, [['antigravity.openConversation', second]]);
});

test('restore retries a temporarily unavailable panel and respects a later user selection', async t => {
  const { history, first, second, calls, vscode } = await setup(t);
  const handler = vscode.commands.executeCommand;
  let attempts = 0;
  vscode.commands.executeCommand = async (...args) => {
    if (!attempts++) throw new Error('panel not ready');
    return handler(...args);
  };
  await history.resume(first, new AbortController().signal);
  await history.resume(second, new AbortController().signal);
  assert.deepEqual(calls, [['antigravity.openConversation', first]]);
});

test('active work prevents switching and missing metadata never selects a different thread', async t => {
  const { history, bookmarks, file } = await setup(t);
  const db = new DatabaseSync(file);
  db.exec('UPDATE conversation_summaries SET not_fully_idle=1');
  await assert.rejects(history.capture(), /仍有 Agent 任务/);
  db.exec('DROP TABLE conversation_summaries');
  db.close();
  assert.equal(await history.capture(), undefined);
  assert.equal(bookmarks.size, 0);
});
