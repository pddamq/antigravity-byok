const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { readFileSync } = require('node:fs');
const Module = require('node:module');

async function setup(t, previous, shared) {
  let provider, saved = previous;
  const commands = {};
  const outbound = [];
  const calls = [];
  const pending = [];
  const views = {};
  function view(name) {
    let handle;
    const webview = {
      cspSource: 'file:', asWebviewUri: uri => uri,
      onDidReceiveMessage: callback => { handle = callback; },
      postMessage: message => {
        outbound.push(message);
        const win = views[name];
        win.dispatchEvent(new win.MessageEvent('message', { data: message }));
      }
    };
    return { webview, onDidDispose() {}, reveal() {}, mount() {
      const win = views[name] = new JSDOM(webview.html, { runScripts: 'outside-only' }).window;
      t.after(() => win.close());
      win.acquireVsCodeApi = () => ({ postMessage: message => pending.push(handle(message)) });
      win.eval(readFileSync(`media/${name}.js`, 'utf8'));
      return id => win.document.getElementById(id);
    } };
  }
  const dashboard = view('dashboard');
  const vscode = {
    workspace: { isTrusted: true, workspaceFolders: [] },
    env: { appRoot: 'C:/test-app/resources/app' },
    ViewColumn: { Active: 1 },
    Uri: { joinPath: (base, child) => base + '/' + child },
    commands: {
      registerCommand: (name, fn) => { commands[name] = fn; },
      executeCommand: async () => {}
    },
    window: {
      createWebviewPanel: () => dashboard,
      showInformationMessage: async () => '启动原生窗口',
      registerWebviewViewProvider: (_, value) => { provider = value; },
      activeTextEditor: {
        selection: { isEmpty: false },
        document: { languageId: 'js', getText: () => 'let n = 2;' }
      }
    }
  };
  const load = Module._load;
  t.mock.method(Module, '_load', function (name, ...args) {
    return name === 'vscode' ? vscode : load.call(this, name, ...args);
  });
  // Each test has its own mock extension host and webviews.
  delete require.cache[require.resolve('../out/extension')];
  delete require.cache[require.resolve('../out/render')];
  delete require.cache[require.resolve('../out/native')];
  const { activate } = require('../out/extension');
  t.mock.method(global, 'fetch', async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/models')) return Response.json({ data: [{ id: 'alpha' }] });
    return new Response('data: {"choices":[{"delta":{"content":"<b>你好</b>"}}]}\n\ndata: {"usage":{"total_tokens":12}}\n\ndata: [DONE]\n\n');
  });
  await activate({
    extensionUri: 'file:///extension', subscriptions: [], globalStorageUri: { fsPath: 'C:/test-storage' },
    secrets: shared || { get: async () => JSON.stringify(saved), store: async (_, data) => { saved = JSON.parse(data); } }
  });
  const sidebar = view('panel');
  provider.resolveWebviewView(sidebar);
  const el = sidebar.mount();
  el('config').click();
  const dash = dashboard.mount();
  const flush = () => Promise.all(pending.splice(0));
  return { el, dash, flush, outbound, calls, commands, vscode, saved: () => saved };
}

test('native launch uses selected IDs, separate IDE data and temporary credentials; stop releases gateway',
  { skip: process.platform !== 'win32' }, async t => {
    const previous = { active: 'one', entries: [
      { id: 'one', base: 'https://example.org/v1', model: 'alpha', key: 'dummy-secret' },
      { id: 'two', base: 'https://other.example.org/v1', model: 'beta', key: '' }
    ] };
    const { dash, flush, outbound, commands, vscode } = await setup(t, previous);
    const fs = require('node:fs');
    const exists = fs.existsSync;
    t.mock.method(fs, 'existsSync', file => String(file).endsWith('Antigravity IDE.exe') || exists(file));
    let launched;
    t.mock.method(require('node:child_process'), 'spawn', (exe, args, options) => {
      launched = { exe, args, options };
      return Object.assign(new (require('node:events').EventEmitter)(), { unref() {} });
    });
    t.after(() => commands['orbit.nativeStop']());
    assert.equal(dash('native').hidden, false);
    vscode.workspace.workspaceFile = { scheme: 'file', fsPath: 'C:/demo/one.code-workspace' };
    vscode.workspace.workspaceFolders = [{ uri: { scheme: 'file', fsPath: 'C:/demo/folder' } }];
    const choices = dash('nativeList').querySelectorAll('input');
    assert.ok(choices[0].checked && !choices[1].checked);
    choices[0].click();
    choices[1].click();
    choices[0].click();
    assert.equal(choices[1].parentElement.querySelector('.tier').hidden, false);
    assert.equal(choices[0].parentElement.querySelector('.tier').hidden, true);
    dash('nativeStart').click();
    await flush();
    assert.ok(launched.args.includes('--user-data-dir'));
    assert.ok(launched.args.includes('--extensions-dir'));
    assert.equal(launched.args.at(-1), 'C:/demo/one.code-workspace');
    assert.ok(!JSON.stringify(launched).includes('dummy-secret'));
    const env = launched.options.env;
    assert.equal(env.AGY_LLM_GATEWAY_WIRE_PROTOCOL, 'openai');
    assert.equal(env.AGY_LLM_GATEWAY_TIER_PRO, 'beta');
    assert.equal(env.AGY_LLM_GATEWAY_TIER_FLASH, 'beta');
    assert.equal(env.AGY_LLM_GATEWAY_TIER_FLASH_LITE, 'beta');
    assert.ok(!JSON.stringify(outbound).includes(env.AGY_LLM_GATEWAY_API_KEY));
    assert.equal(dash('nativeStop').hidden, false);
    assert.equal(dash('add').disabled, true);
    assert.equal(dash('nativeList').querySelectorAll('input:checked').length, 2);
    dash('nativeStop').click();
    await flush();
    assert.equal(dash('nativeStop').hidden, true);
    vscode.workspace.isTrusted = false;
    dash('nativeStart').click();
    await flush();
    assert.match(dash('status').textContent, /可信/);
  });

test('stop while confirmation is open prevents a late confirmation launching the IDE',
  { skip: process.platform !== 'win32' }, async t => {
    const { dash, flush, commands, vscode } = await setup(t, { base: 'https://example.org/v1', model: 'demo', key: '' });
    t.after(() => commands['orbit.nativeStop']());
    const confirm = Promise.withResolvers();
    vscode.window.showInformationMessage = () => confirm.promise;
    t.mock.method(require('node:fs'), 'existsSync', () => true);
    const spawn = t.mock.method(require('node:child_process'), 'spawn', () => { throw new Error('unexpected launch'); });
    dash('nativeStart').click();
    assert.equal(dash('nativeStop').hidden, false);
    assert.equal(dash('nativeStop').textContent, '取消启动');
    commands['orbit.nativeStop']();
    confirm.resolve('启动原生窗口');
    await flush();
    assert.equal(spawn.mock.callCount(), 0);
    assert.equal(dash('nativeBadge').hidden, true);
    assert.equal(dash('nativeStart').disabled, false);
    assert.match(dash('nativeStatus').textContent, /已取消启动/);
  });

test('a stopped session cannot overwrite the status of a new session',
  { skip: process.platform !== 'win32' }, async t => {
    const { dash, flush, commands } = await setup(t, { base: 'https://example.org/v1', model: 'demo', key: '' });
    t.after(() => commands['orbit.nativeStop']());
    t.mock.method(require('node:fs'), 'existsSync', () => true);
    t.mock.method(require('node:child_process'), 'spawn', () => Object.assign(new (require('node:events').EventEmitter)(), { unref() {} }));
    const callbacks = [];
    t.mock.method(require('../out/gateway'), 'startGateway', async (_, notify) => {
      callbacks.push(notify);
      return { env: {}, dispose() {} };
    });
    dash('nativeStart').click();
    await flush();
    dash('nativeStop').click();
    callbacks[0]('failed', 504);
    assert.match(dash('nativeStatus').textContent, /已停止转发/);
    dash('nativeStart').click();
    await flush();
    callbacks[1]('catalog');
    callbacks[0]('failed', 504);
    assert.match(dash('nativeStatus').textContent, /已向原生窗口返回模型列表/);
  });

test('two windows save independently and stale profiles cannot send after another window deletes them', async t => {
  let value;
  const shared = { get: async () => value, store: async (_, next) => { value = next; } };
  const a = await setup(t, undefined, shared);
  const b = await setup(t, undefined, shared);
  for (const [window, model] of [[a, 'alpha'], [b, 'beta']]) {
    window.dash('openai').click();
    window.dash('model').value = model;
    window.dash('save').click();
    await window.flush();
  }
  assert.deepEqual(JSON.parse(value).entries.map(p => p.model), ['alpha', 'beta']);
  const remove = b.dash('cards').querySelector('.remove');
  remove.click(); remove.click();
  await b.flush();
  a.el('question').value = 'draft';
  a.el('send').click();
  await a.flush();
  assert.equal(b.calls.length + a.calls.length, 0);
  assert.equal(a.el('question').value, 'draft');
  assert.match(a.el('status').textContent, /已刷新配置/);
});

test('truncated text is not counted or sent in the next turn', async t => {
  const { el, dash, flush, calls } = await setup(t, { base: 'https://example.org/v1', model: 'demo', key: '' });
  global.fetch.mock.mockImplementationOnce(async () => new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'));
  el('question').value = 'first';
  el('send').click();
  await flush();
  assert.match(el('status').textContent, /提前中断/);
  assert.equal(dash('completed').textContent, '0');
  assert.equal(el('question').value, 'first');
  el('question').value = 'next';
  el('send').click();
  await flush();
  assert.deepEqual(JSON.parse(calls[0].init.body).messages, [{ role: 'user', content: 'next' }]);
});

test('dashboard and sidebar: configure, select, stream and show real usage', async t => {
  const { el, dash, flush, outbound, calls, commands, saved } = await setup(t);
  assert.equal(dash('settings').hidden, false);
  dash('openai').click();
  dash('key').value = 'dummy-secret';
  dash('fetch').click();
  await flush();
  assert.equal(dash('model').value, 'alpha');
  dash('save').click();
  await flush();
  assert.equal(saved().entries[0].key, 'dummy-secret');
  assert.equal(dash('key').value, '');
  assert.equal(el('chat').hidden, false);
  await commands['orbit.askSelection']();
  assert.match(el('question').value, /let n = 2/);
  assert.equal(calls.length, 1);
  el('send').click();
  await flush();
  assert.match(el('log').textContent, /<b>你好<\/b>/);
  assert.equal(el('log').querySelector('b'), null);
  el('question').value = '继续';
  el('send').click();
  await flush();
  assert.equal(JSON.parse(calls[2].init.body).messages.length, 3);
  assert.equal(dash('tokens').textContent, '24');
  assert.equal(dash('requests').textContent, '2');
  dash('add').click();
  dash('ollama').click();
  dash('model').value = 'local';
  dash('save').click();
  await flush();
  assert.equal(el('log').textContent, '');
  assert.equal(saved().entries[1].key, '');
  assert.equal(el('switcher').options.length, 2);
  el('switcher').selectedIndex = 0;
  el('switcher').onchange();
  await flush();
  assert.equal(saved().active, saved().entries[0].id);
  assert.equal(dash('cards').querySelector('.selected strong').textContent, 'alpha');
  assert.ok(!JSON.stringify(outbound).includes('dummy-secret'));
});

test('legacy configuration works before first save, and deleting last entry clears storage', async t => {
  const previous = { base: 'https://example.org/v1', model: 'legacy', key: 'legacy-key' };
  const { el, dash, saved, flush, calls, outbound } = await setup(t, previous);
  assert.equal(el('switcher').options[0].text, previous.model);
  assert.equal(dash('settings').hidden, true);
  el('question').value = 'hello';
  el('send').click();
  await flush();
  assert.equal(calls[0].init.headers.Authorization, 'Bearer legacy-key');
  dash('cards').querySelector('button').click();
  dash('model').value = 'renamed';
  dash('save').click();
  await flush();
  assert.equal(saved().entries[0].key, previous.key);
  assert.equal(el('switcher').options[0].text, 'renamed');
  const remove = dash('cards').querySelector('.remove');
  remove.click();
  assert.equal(saved().entries.length, 1);
  remove.click();
  await flush();
  assert.deepEqual(saved().entries, []);
  assert.equal(el('send').disabled, true);
  assert.equal(dash('settings').hidden, false);
  assert.ok(!JSON.stringify(outbound).includes(previous.key));
});
