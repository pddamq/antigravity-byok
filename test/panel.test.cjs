const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { readFileSync } = require('node:fs');
const Module = require('node:module');

async function setup(t, previous) {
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
    ViewColumn: { Active: 1 },
    Uri: { joinPath: (base, child) => base + '/' + child },
    commands: {
      registerCommand: (name, fn) => { commands[name] = fn; },
      executeCommand: async () => {}
    },
    window: {
      createWebviewPanel: () => dashboard,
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
  const { activate } = require('../out/extension');
  t.mock.method(global, 'fetch', async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/models')) return Response.json({ data: [{ id: 'alpha' }] });
    return new Response('data: {"choices":[{"delta":{"content":"<b>你好</b>"}}]}\n\ndata: {"usage":{"total_tokens":12}}\n\ndata: [DONE]\n\n');
  });
  await activate({
    extensionUri: 'file:///extension', subscriptions: [],
    secrets: { get: async () => JSON.stringify(saved), store: async (_, data) => { saved = JSON.parse(data); } }
  });
  const sidebar = view('panel');
  provider.resolveWebviewView(sidebar);
  const el = sidebar.mount();
  el('config').click();
  const dash = dashboard.mount();
  const flush = () => Promise.all(pending.splice(0));
  return { el, dash, flush, outbound, calls, commands, saved: () => saved };
}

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
