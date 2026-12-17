const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { readFileSync } = require('node:fs');
const Module = require('node:module');

async function setup(t, previous, shared, initial = {}) {
  let saved = previous;
  const bar = { show() { this.visible = true; }, dispose() { this.visible = false; } };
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
    return { webview, onDidDispose() {}, dispose() {}, reveal() {}, mount() {
      const win = views[name] = new JSDOM(webview.html, { runScripts: 'outside-only' }).window;
      t.after(() => win.close());
      win.acquireVsCodeApi = () => ({ postMessage: message => pending.push(handle(message)) });
      win.eval(readFileSync('media/dashboard.js', 'utf8'));
      return id => win.document.getElementById(id);
    } };
  }
  const dashboard = view('dashboard');
  const sidebar = view('sidebar');
  const state = new Map();
  const cache = new Map();
  if (initial.binding) state.set('lullaby.workspaceHub', initial.binding);
  const writes = [];
  let url = initial.url;
  const configuration = {
    inspect: () => ({ workspaceValue: url }), get: () => url,
    update: async (key, value, target) => {
      assert.equal(key, 'serverUrl');
      assert.equal(target, 2);
      writes.push(value);
      url = value;
    }
  };
  const vscode = {
    ConfigurationTarget: { Workspace: 2 },
    workspace: { isTrusted: true, workspaceFolders: [{uri:{scheme:'file',fsPath:'C:/test-workspace'}}],
      getConfiguration: () => configuration, onDidChangeConfiguration: callback => { configuration.changed = callback; } },
    env: { appRoot: 'C:/test-app/resources/app', openExternal: async () => true },
    ViewColumn: { Active: 1 },
    StatusBarAlignment: { Right: 2 },
    Uri: { joinPath: (base, child) => base + '/' + child, parse: url => url },
    commands: {
      registerCommand: (name, fn) => { commands[name] = fn; },
      executeCommand: async () => {}
    },
    window: {
      createWebviewPanel: () => dashboard,
      registerWebviewViewProvider: (_, provider) => provider.resolveWebviewView(sidebar),
      showInformationMessage: async (_, __, ...actions) => actions.includes('跳过检测并启用') ? '跳过检测并启用' : actions[0],
      createStatusBarItem: () => bar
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
  delete require.cache[require.resolve('../out/conversations')];
  const { activate, deactivate } = require('../out/extension');
  t.after(() => deactivate());
  t.mock.method(global, 'fetch', async (url, init) => {
    calls.push({ url, init });
    assert.ok(url.endsWith('/models'));
    return Response.json({ data: [{ id: 'alpha' }] });
  });
  await activate({
    extension: { packageJSON: require('../package.json') },
    globalState: { get: (key, fallback) => state.get(key) ?? fallback, update: async (key, value) => state.set(key, value) },
    workspaceState: { get: key => state.get(key), update: async (key, value) => state.set(key, value) },
    extensionUri: 'file:///extension', subscriptions: [], globalStorageUri: { fsPath: 'C:/test-storage' },
    secrets: shared || {
      get: async key => key === 'orbit.profile.v1' ? JSON.stringify(saved) : cache.get(key),
      store: async (key, data) => { if (key === 'orbit.profile.v1') saved = JSON.parse(data); else cache.set(key, data); },
      delete: async key => cache.delete(key)
    }
  });
  const side = sidebar.mount();
  commands[bar.command]();
  const dash = dashboard.mount();
  const flush = () => Promise.all(pending.splice(0));
  return { bar, side, dash, flush, outbound, calls, commands, vscode, saved: () => saved, state, writes, configuration, cache };
}

const previous = { active: 'one', entries: [
  { id: 'one', base: 'https://example.org/v1', model: 'alpha', key: 'dummy-secret' },
  { id: 'two', base: 'https://other.example.org/v1', model: 'beta', key: '' }
] };

function mockHub(t, commands) {
  const children = [];
  const fs = require('node:fs');
  const exists = fs.existsSync;
  t.mock.method(fs, 'existsSync', file => /agy(\.exe)?$/.test(String(file)) || exists(file));
  t.mock.method(require('node:child_process'), 'spawn', (exe, args, options) => {
    const child = Object.assign(new (require('node:events').EventEmitter)(), {
      exe, args, options, exitCode: null, signalCode: null, kill() { this.killed = true; }
    });
    children.push(child);
    return child;
  });
  global.fetch.mock.mockImplementation(async url => {
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/healthz$/);
    return Response.json({status:'ok'});
  });
  t.after(() => commands['orbit.nativeStop']());
  return children;
}

test('activity bar and dashboard share a switch and never launch a second IDE', async t => {
  const { side, dash, bar, flush, outbound, commands, writes, state, vscode } = await setup(t, previous);
  const children = mockHub(t, commands);
  const choices = side('nativeList').querySelectorAll('input');
  choices[0].click(); choices[1].click(); choices[0].click();
  assert.equal(choices[1].parentElement.querySelector('.tier').hidden, false);
  side('gatewaySwitch').click();
  await flush();
  assert.equal(children.length, 1);
  const [child] = children;
  assert.match(child.exe, /agy(\.exe)?$/);
  assert.ok(child.args.includes('--hub') && !child.args.includes('--new-window'));
  assert.equal(child.options.cwd, 'C:/test-workspace');
  assert.ok(child.args.includes('--add-dir=C:/test-workspace'));
  const env = child.options.env;
  assert.equal(env.AGY_LLM_GATEWAY_TIER_FLASH_LITE, 'beta');
  assert.equal(env.AGY_LLM_GATEWAY_TIER_FLASH, 'beta');
  assert.equal(env.AGY_LLM_GATEWAY_TIER_PRO, 'beta');
  assert.equal(writes[0], 'http://127.0.0.1:' + child.args[2]);
  assert.notEqual(writes[0], env.AGY_LLM_GATEWAY_URL);
  assert.equal(writes.length, 1);
  assert.ok(!JSON.stringify([outbound, writes, child.options, [...state]]).includes('dummy-secret'));
  assert.ok(!JSON.stringify([outbound, writes, [...state]]).includes(env.AGY_LLM_GATEWAY_API_KEY));
  assert.equal(dash('gatewaySwitch').getAttribute('aria-checked'), 'true');
  assert.equal(dash('add').disabled, true);
  assert.equal(dash('nativeList').querySelectorAll('input:checked').length, 2);
  assert.match(bar.text, /待连接/);
  dash('gatewaySwitch').click();
  await flush();
  assert.equal(side('gatewaySwitch').getAttribute('aria-checked'), 'false');
  assert.equal(child.killed, true);
  assert.equal(writes.length, 2);
  assert.equal(writes[1], undefined);
  assert.equal(state.get('lullaby.workspaceHub'), undefined);
  vscode.workspace.isTrusted = false;
  side('gatewaySwitch').click();
  await flush();
  assert.match(dash('status').textContent, /可信/);
  assert.equal(children.length, 1);
});

test('restore old workspace value on stop without overwriting an external settings change', async t => {
  const old = 'http://127.0.0.1:3456';
  const { configuration, commands, writes } = await setup(t, previous, undefined, {url:old});
  mockHub(t, commands);
  await commands['orbit.nativeStart']();
  await commands['orbit.nativeStop']();
  assert.equal(writes[1], old);
  await commands['orbit.nativeStart']();
  await configuration.update('serverUrl', 'http://127.0.0.1:9999', 2);
  configuration.changed({affectsConfiguration: key => key === 'antigravity.serverUrl'});
  await commands['orbit.nativeStop']();
  assert.equal(configuration.get(), 'http://127.0.0.1:9999');
});

test('an existing conversation returns with one URL restore and no forced reconnect', async t => {
  const {commands, vscode, writes, state} = await setup(t, previous);
  mockHub(t, commands);
  const history = require('../out/conversations').Conversations.prototype;
  t.mock.method(history,'capture',async ()=>'current-thread');
  const resume=t.mock.method(history,'resume',async()=>{});
  const actions=[];
  vscode.commands.executeCommand=async name=>actions.push(name);
  await commands['orbit.nativeStart']();
  await commands['orbit.nativeStop']();
  assert.deepEqual(actions,['antigravity.panel.focus']);
  assert.equal(writes.length,2);
  assert.equal(writes[1],undefined);
  assert.equal(resume.mock.callCount(),1);
  assert.equal(resume.mock.calls[0].arguments[0],'current-thread');
  assert.equal(resume.mock.calls[0].arguments.length,2);
  assert.equal(state.get('lullaby.resumeAfterBackendReload'),undefined);
});

test('after traffic, cancelling recovery leaves the Hub active; confirmation restores before restarting', async t => {
  const {commands, vscode, writes, state, dash} = await setup(t, previous);
  const children=mockHub(t, commands);
  const history = require('../out/conversations').Conversations.prototype;
  t.mock.method(history,'capture',async ()=>'current-thread');
  const resume=t.mock.method(history,'resume',async()=>{});
  let traffic;
  t.mock.method(require('../out/gateway'),'startGateway',async(_,notify)=>{
    traffic=notify;
    return {env:{},dispose(){}};
  });
  await commands['orbit.nativeStart']();
  traffic('request'); traffic('success');
  vscode.window.showWarningMessage = async()=>undefined;
  await commands['orbit.nativeStop']();
  assert.equal(writes.length,1);
  assert.equal(dash('gatewaySwitch').getAttribute('aria-checked'),'true');
  assert.ok(!children[0].killed);
  const actions=[];
  vscode.window.showWarningMessage = async()=> '重启扩展宿主并恢复';
  vscode.commands.executeCommand=async cmd=>{
    actions.push(cmd);
    assert.equal(writes.length,2);
    assert.equal(writes[1],undefined);
    assert.equal(state.get('lullaby.resumeAfterBackendReload').id,'current-thread');
    assert.equal(children[0].killed,true);
  };
  await commands['orbit.nativeStop']();
  assert.deepEqual(actions,['workbench.action.restartExtensionHost']);
  assert.equal(resume.mock.callCount(),0);
});

test('manual panel recovery is available when off and requires explicit confirmation', async t => {
  const {side,dash,vscode,flush,writes}=await setup(t,previous);
  const actions=[];
  vscode.commands.executeCommand=async cmd=>actions.push(cmd);
  assert.equal(side('recoverOfficial').hidden,false);
  vscode.window.showWarningMessage=async()=>undefined;
  side('recoverOfficial').click();
  await flush();
  assert.deepEqual(actions,[]);
  vscode.window.showWarningMessage=async()=> '重启扩展宿主并恢复';
  dash('recoverOfficial').click();
  await flush();
  assert.deepEqual(actions,['workbench.action.restartExtensionHost']);
  assert.deepEqual(writes,[]);
});

test('when the native panel fails to open, the old URL is restored and the Hub is stopped', async t => {
  const { side, flush, commands, writes, vscode } = await setup(t, previous);
  const children = mockHub(t, commands);
  vscode.commands.executeCommand = async () => { throw new Error('panel unavailable'); };
  side('gatewaySwitch').click();
  await flush();
  assert.equal(writes.length, 2);
  assert.equal(writes[1], undefined);
  assert.equal(children[0].killed, true);
  assert.equal(side('gatewaySwitch').getAttribute('aria-checked'), 'false');
  assert.match(side('status').textContent, /panel unavailable/);
});

test('recover a stale binding on activation without turning the switch back on', async t => {
  const url = 'http://127.0.0.1:9876';
  const { state, writes, dash } = await setup(t, previous, undefined, {url, binding:{url, previous:''}});
  assert.deepEqual(writes, ['']);
  assert.equal(dash('gatewaySwitch').getAttribute('aria-checked'), 'false');
  assert.equal(state.get('lullaby.workspaceHub'), undefined);
});

test('manual stop does not discard an in-flight request without explicit confirmation', async t => {
  const { commands, dash, vscode } = await setup(t, previous);
  const children = mockHub(t, commands);
  const gateway = { inFlight: 1, env: {}, dispose() {} };
  t.mock.method(require('../out/gateway'), 'startGateway', async () => gateway);
  vscode.window.showWarningMessage = async () => undefined;
  await commands['orbit.nativeStart']();
  await commands['orbit.nativeStop']();
  assert.equal(dash('gatewaySwitch').getAttribute('aria-checked'), 'true');
  assert.ok(!children[0].killed);
  vscode.window.showWarningMessage = async () => '强制关闭';
  await commands['orbit.nativeStop']();
  assert.equal(children[0].killed, true);
});

test('history action falls back to the native picker if the project has no local index', async t => {
  const { side, flush, vscode } = await setup(t, previous);
  const calls = [];
  vscode.commands.executeCommand = async command => calls.push(command);
  vscode.workspace.workspaceFolders = [];
  side('history').click();
  await flush();
  assert.deepEqual(calls, ['antigravity.searchConversations']);
});

test('cancel before confirmation never starts a backend', async t => {
  const { dash, flush, commands, vscode, writes } = await setup(t, previous);
  const children = mockHub(t, commands);
  const confirm = Promise.withResolvers();
  vscode.window.showInformationMessage = () => confirm.promise;
  dash('gatewaySwitch').click();
  assert.equal(dash('gatewaySwitch').title, '取消启动');
  await commands['orbit.nativeStop']();
  confirm.resolve('启用');
  await flush();
  assert.equal(children.length, 0);
  assert.equal(writes.length, 0);
  assert.match(dash('nativeStatus').textContent, /已取消启动/);
});

test('before switching, verify every selected profile, warn before any writes, and reuse cached failures',async t=>{
  const {side,dash,vscode,flush,writes,commands,outbound}=await setup(t,previous);
  const children=mockHub(t,commands);
  const verified=[];
  t.mock.method(require('../out/probe'),'probeModel',async p=>{
    verified.push(p.model);
    return {status:p.model==='alpha'?'agent':'text',detail:'tool check',checkedAt:Date.now(),stream:true};
  });
  const warnings=[];
  vscode.window.showInformationMessage=async()=> '检测并启用';
  vscode.window.showWarningMessage=async(_,opts)=>{warnings.push(opts.detail);return undefined;};
  side('nativeList').querySelectorAll('input')[1].click();
  side('gatewaySwitch').click();
  await flush();
  assert.deepEqual(verified,['alpha','beta']);
  assert.match(warnings[0],/beta/);
  assert.equal(children.length,0);
  assert.equal(writes.length,0);
  assert.equal(dash('gatewaySwitch').getAttribute('aria-checked'),'false');
  assert.equal(dash('cards').querySelector('[data-kind=text]').textContent,'仅返回文本');
  assert.equal(side('nativeList').querySelector('[data-kind=agent]').textContent,'Agent 可用');
  assert.ok(!JSON.stringify(outbound).includes('dummy-secret'));
  vscode.window.showWarningMessage=async()=> '仍然启用';
  side('gatewaySwitch').click();
  await flush();
  assert.equal(children.length,1);
  assert.deepEqual(verified,['alpha','beta']);
});

test('manual probe is opt-in, cached, repeated only on demand and invalidated on edit',async t=>{
  const {side,dash,vscode,flush,cache,outbound}=await setup(t,previous);
  const probe=t.mock.method(require('../out/probe'),'probeModel',async()=>({
    status:'agent',detail:'verified',checkedAt:Date.now(),stream:true,firstMs:34,tokensPerSecond:12
  }));
  vscode.window.showInformationMessage=async()=> undefined;
  dash('cards').querySelector('.probe').click();
  await flush();
  assert.equal(probe.mock.callCount(),0);
  vscode.window.showInformationMessage=async()=> '开始检测';
  for (const el of [side,dash]) {
    el('cards').querySelector('.probe').click();
    await flush();
    assert.match(el('cards').textContent,/34 ms/);
    assert.match(el('cards').textContent,/12 tok\/s/);
  }
  assert.equal(probe.mock.callCount(),2);
  assert.equal(cache.size,1);
  assert.ok(!JSON.stringify(outbound).includes('dummy-secret'));
  dash('cards').querySelector('button').click();
  dash('model').value = 'changed';
  dash('save').click();
  await flush();
  assert.equal(cache.size,0);
  assert.equal(side('cards').querySelector('.probeBadge').textContent,'未检测');
});

test('canceling the preflight never enables the gateway or saves a false result',async t=>{
  const {side,commands,vscode,cache,flush,writes}=await setup(t,previous);
  const children=mockHub(t,commands);
  const started=Promise.withResolvers();
  vscode.window.showInformationMessage=async()=> '检测并启用';
  t.mock.method(require('../out/probe'),'probeModel',async(_,signal)=>{
    started.resolve();
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  });
  side('gatewaySwitch').click();
  await started.promise;
  assert.equal(side('probeProgress').hidden,false);
  side('cancelProbe').click();
  await flush();
  assert.equal(children.length,0);
  assert.equal(cache.size,0);
  assert.equal(writes.length,0);
  assert.equal(side('gatewaySwitch').getAttribute('aria-checked'),'false');
});

test('stale gateway callbacks cannot change a stopped or restarted session', async t => {
  const { dash, commands } = await setup(t, previous);
  const children = mockHub(t, commands);
  const callbacks = [];
  t.mock.method(require('../out/gateway'), 'startGateway', async (_, notify) => {
    callbacks.push(notify);
    return { env: {}, dispose() {} };
  });
  await commands['orbit.nativeStart']();
  await commands['orbit.nativeStop']();
  callbacks[0]('failed', 504);
  assert.match(dash('nativeStatus').textContent, /已关闭/);
  await commands['orbit.nativeStart']();
  callbacks[1]('catalog');
  callbacks[0]('failed', 504);
  children[0].emit('exit');
  assert.match(dash('nativeStatus').textContent, /已获取模型列表/);
});

test('only gateway controls are present in the activity bar and native Agent title', async t => {
  const { dash, bar, commands, calls, outbound } = await setup(t);
  const { contributes } = require('../package.json');
  assert.deepEqual(Object.keys(commands).sort(), ['orbit.dashboard', 'orbit.history', 'orbit.nativeStart', 'orbit.nativeStop']);
  assert.deepEqual(contributes.commands.map(c => c.command).sort(), Object.keys(commands).sort());
  assert.equal(contributes.views.lullaby[0].id, 'orbit.gateway');
  assert.match(contributes.menus['view/title'][0].when, /antigravity\.panel/);
  assert.ok(bar.visible);
  assert.equal(bar.command, 'orbit.dashboard');
  assert.equal(dash('settings').ownerDocument.querySelector('textarea, #chat, #toChat, #composer, #usage'), null);
  assert.ok(outbound.every(({ data }) => !data || (!Object.hasOwn(data, 'messages') && !Object.hasOwn(data, 'stats'))));
  assert.equal(dash('gatewaySwitch').disabled, true);
  assert.equal(calls.length, 0);
});

test('update checks sync both views, preserve the model draft and only open a link on click', async t => {
  const { dash, side, flush, vscode, state, calls } = await setup(t);
  const links = [];
  const page = 'https://github.com/pddamq/antigravity-byok/releases';
  const url = `${page}/download/v9.0.0/extension.vsix`;
  vscode.env.openExternal = async uri => { links.push(uri); return true; };
  assert.equal(calls.length,0);
  assert.equal(side('autoUpdate').checked,false);
  assert.equal(dash('version').textContent,`安眠曲 v${require('../package.json').version}`);
  assert.equal(side('downloadUpdate').hidden,true);
  dash('model').value='unsaved-model';
  global.fetch.mock.mockImplementation(async()=>Response.json({tag_name:'v9.0.0',
    assets:[{name:'extension.vsix',state:'uploaded',browser_download_url:url}]}));
  side('checkUpdate').click();
  await flush();
  assert.match(dash('updateStatus').textContent,/v9.0.0/);
  assert.equal(dash('model').value,'unsaved-model');
  assert.equal(side('downloadUpdate').hidden,false);
  assert.deepEqual(links,[]);
  dash('downloadUpdate').click();
  side('releases').click();
  await flush();
  assert.deepEqual(links,[url,`${page}/tag/v9.0.0`]);
  dash('autoUpdate').click();
  await flush();
  assert.equal(side('autoUpdate').checked,true);
  assert.equal(state.get('lullaby.updates.auto'),true);
});

test('two windows merge edits and block catalog requests for deleted profiles', async t => {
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
  a.dash('cards').querySelector('button').click();
  a.dash('fetch').click();
  await a.flush();
  assert.equal(b.calls.length + a.calls.length, 0);
  assert.match(a.dash('status').textContent, /已刷新配置/);
});

test('save, list and change default without sending any inference request', async t => {
  const { dash, flush, outbound, calls, saved } = await setup(t);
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
  assert.equal(dash('native').hidden, false);
  dash('add').click();
  assert.equal(dash('gatewaySwitch').disabled, true);
  dash('ollama').click();
  dash('model').value = 'local';
  dash('save').click();
  await flush();
  assert.equal(saved().entries[1].key, '');
  assert.equal(dash('nativeList').querySelector('input:checked').value, saved().entries[1].id);
  dash('cards').querySelector('button.primary').click();
  await flush();
  assert.equal(saved().active, saved().entries[0].id);
  assert.equal(dash('nativeList').querySelector('input:checked').value, saved().active);
  assert.equal(dash('cards').querySelector('.selected strong').textContent, 'alpha');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.openai.com/v1/models');
  assert.ok(!JSON.stringify(outbound).includes('dummy-secret'));
});

test('legacy configuration can still list models and deleting the last entry clears storage', async t => {
  const previous = { base: 'https://example.org/v1', model: 'legacy', key: 'legacy-key' };
  const { dash, saved, flush, calls, outbound } = await setup(t, previous);
  assert.equal(dash('cards').querySelector('strong').textContent, previous.model);
  dash('cards').querySelector('button').click();
  assert.equal(dash('protocol').value, 'chat');
  dash('fetch').click();
  await flush();
  assert.equal(calls[0].init.headers.Authorization, 'Bearer legacy-key');
  dash('model').value = 'renamed';
  dash('save').click();
  await flush();
  assert.equal(saved().entries[0].key, previous.key);
  assert.equal(dash('cards').querySelector('strong').textContent, 'renamed');
  const remove = dash('cards').querySelector('.remove');
  remove.click();
  assert.equal(saved().entries.length, 1);
  remove.click();
  await flush();
  assert.deepEqual(saved().entries, []);
  assert.equal(dash('gatewaySwitch').disabled, true);
  assert.equal(dash('settings').hidden, false);
  assert.ok(!JSON.stringify(outbound).includes(previous.key));
});

test('protocol presets, saved limits, edit and credential isolation for both gateway controls', async t => {
  const { dash, side, flush, calls, outbound, saved } = await setup(t);
  dash('anthropic').click();
  assert.equal(dash('protocol').value, 'anthropic');
  assert.equal(dash('base').value, 'https://api.anthropic.com/v1');
  assert.match(dash('protocolHint').textContent, /\/messages/);
  dash('limit').value = '2048';
  dash('key').value = 'anthropic-test-key';
  dash('fetch').click();
  await flush();
  assert.equal(calls[0].init.headers['x-api-key'], 'anthropic-test-key');
  dash('save').click();
  await flush();
  assert.equal(saved().entries[0].protocol, 'anthropic');
  assert.equal(saved().entries[0].maxOutputTokens, 2048);
  side('cards').querySelector('button').click();
  assert.equal(side('protocol').value, 'anthropic');
  assert.equal(side('limit').value, '2048');
  side('openaiResponses').click();
  assert.equal(side('protocol').value, 'responses');
  assert.equal(side('base').value, 'https://api.openai.com/v1');
  assert.equal(side('limit').value, '');
  side('fetch').click();
  await flush();
  assert.deepEqual(calls[1].init.headers, {});
  side('save').click();
  await flush();
  assert.equal(saved().entries[0].protocol, 'responses');
  assert.equal(saved().entries[0].key, '');
  assert.match(dash('cards').textContent, /Responses/);
  assert.ok(!JSON.stringify(outbound).includes('anthropic-test-key'));
});
