// Opt-in smoke test for the bundled Antigravity panel. Never run against a user's workspace.
const path = require('node:path');
const os = require('node:os');
const { mkdtemp, mkdir, copyFile, readdir, writeFile, readFile, rm } = require('node:fs/promises');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const assert = require('node:assert/strict');

async function run() {
  const vscode = require('vscode');
  const folder = vscode.workspace.workspaceFolders?.[0].uri.fsPath;
  assert.equal(path.relative(folder, process.env.LULLABY_SMOKE_DIR), '');
  assert.equal(path.relative(path.dirname(folder), os.tmpdir()), '');
  assert.match(path.basename(folder), /^lullaby-smoke-/);
  const config = () => vscode.workspace.getConfiguration('antigravity');
  assert.equal(config().inspect('serverUrl').workspaceValue, undefined);
  const extension = vscode.extensions.getExtension('google.google-antigravity');
  assert.ok(extension);
  await extension.activate();
  const plugin = vscode.extensions.getExtension('local-tools.orbit-model-chat');
  assert.ok(plugin);
  await plugin.activate();
  await vscode.commands.executeCommand('orbit.gateway.focus');
  await vscode.commands.executeCommand('orbit.dashboard');
  console.log('LULLABY_TEST sidebar and dashboard ready');
  await vscode.commands.executeCommand('antigravity.panel.focus');
  console.log('LULLABY_TEST native panel ready');
  await delay(4500);
  const { NativeSession } = require('../out/native');
  const state = new Map();
  const workspaceState = { get: key => state.get(key), update: (key, value) => state.set(key, value) };
  const storageUri = driver.storageUri;
  assert.equal(path.relative(os.homedir(), process.env.LULLABY_STORAGE), '');
  const { Conversations } = require('../out/conversations');
  const conversations = new Conversations({ workspaceState, storageUri });
  let id = process.env.LULLABY_CONVERSATION;
  async function verifyCursor() {
    for (let n = 0; n < 24; n++) {
      if (await conversations.capture() === id) return;
      await delay(250);
    }
    assert.fail('Test conversation not selected in the native panel');
  }
  await vscode.commands.executeCommand('antigravity.openConversation', id);
  await verifyCursor();
  console.log('LULLABY_TEST native conversation selected');
  const session = new NativeSession({ workspaceState, storageUri }, () => {}, async () => '启用');
  for (const model of ['demo-one', 'demo-two']) {
    try {
      await session.start([{id:'test', model, base:'http://127.0.0.1:1/v1', key:''}]);
      assert.match(config().get('serverUrl'), /^http:\/\/127\.0\.0\.1:\d+$/);
      for (let i = 0; i < 60 && !session.state.discovered; i++) await delay(250);
      assert.equal(session.state.discovered, true, session.state.info);
      console.log('LULLABY_TEST model catalog requested', model);
      await delay(2500);
      await verifyCursor();
      console.log('LULLABY_TEST same conversation after switch');
      if (model === 'demo-one') {
        // A new local thread created after the original backend populated its cache.
        const home = process.env.LULLABY_STORAGE;
        const cli = path.join(home, '.gemini', 'bin', 'agy.exe');
        const dir = path.join(home, '.gemini', 'antigravity', 'conversations');
        const before = new Set(await readdir(dir));
        await promisify(execFile)(cli, ['--app_data_dir=antigravity','--model','initial-model','-p','Second local fixture'], {cwd:folder,timeout:10000});
        const created = (await readdir(dir)).find(f => !before.has(f) && /^[0-9a-f-]{36}\.db$/.test(f));
        assert.ok(created);
        id = created.slice(0, -3);
        await vscode.commands.executeCommand('antigravity.openConversation', id);
        await verifyCursor();
      }
    } finally {
      await session.switchBack();
      assert.equal(config().inspect('serverUrl').workspaceValue, undefined);
      console.log('LULLABY_TEST setting restored');
      await delay(3000);
      await verifyCursor();
      console.log('LULLABY_TEST same conversation on return');
    }
  }
}

let driver;
async function activate(context) {
  if (!process.env.LULLABY_STORAGE || path.relative(os.homedir(), process.env.LULLABY_STORAGE) ||
      !/^byok-ide-/.test(path.basename(os.homedir())) || path.relative(os.tmpdir(), path.dirname(os.homedir()))) return;
  driver = context;
  try {
    await run();
    await writeFile(path.join(os.homedir(), 'result.txt'), 'PASS');
  } catch (error) { await writeFile(path.join(os.homedir(),'result.txt'), String(error.stack).slice(0,600)); }
  finally { await require('vscode').commands.executeCommand('workbench.action.closeWindow'); }
}

async function launch() {
  const {startGateway} = require('../out/gateway');
  const root = await mkdtemp(path.join(os.tmpdir(), 'lullaby-smoke-'));
  const storage = await mkdtemp(path.join(os.tmpdir(), 'byok-ide-'));
  const ext = path.join(storage, 'extensions');
  await mkdir(ext);
  // --extensionTestsPath uses an in-memory workbench database. Run a tiny
  // disposable driver in the isolated profile so the real workspace cursor is flushed.
  const driverDir = path.join(ext, 'local.lullaby-test-1.0.0');
  await mkdir(driverDir);
  await writeFile(path.join(driverDir,'package.json'), JSON.stringify({
    name:'lullaby-test', publisher:'local', version:'1.0.0', engines:{vscode:'^1.90.0'},
    main:'./driver.js', activationEvents:['onStartupFinished']
  }));
  await writeFile(path.join(driverDir,'driver.js'), `module.exports=require(${JSON.stringify(__filename)});`);
  const cli = path.join(storage, '.gemini', 'bin', 'agy.exe');
  await mkdir(path.dirname(cli), { recursive: true });
  await copyFile(path.join(os.homedir(), '.gemini', 'bin', 'agy.exe'), cli);
  const provider = require('node:http').createServer((req, res) => {
    req.resume();
    res.setHeader('Content-Type', 'text/event-stream');
    res.end('data: {"id":"test","object":"chat.completion.chunk","model":"initial-model","choices":[{"index":0,"delta":{"content":"fixture-answer"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  });
  provider.listen(0, '127.0.0.1');
  await require('node:events').once(provider, 'listening');
  let originalCatalog = 0;
  const mock = await startGateway([{model:'initial-model',base:`http://127.0.0.1:${provider.address().port}/v1`,key:''}], event => {
    if (event === 'catalog') { originalCatalog++; console.log('Initial backend catalog', originalCatalog); }
  });
  const env = {...process.env, ...mock.env, LULLABY_SMOKE_DIR:root, LULLABY_STORAGE:storage, USERPROFILE:storage, HOME:storage};
  for (const k of Object.keys(env)) if (/^(ELECTRON_|VSCODE_|CURSOR_)/i.test(k)) delete env[k];
  await promisify(execFile)(cli, ['--app_data_dir=antigravity','--model','initial-model','-p','Reply with a short answer'], {env,cwd:root,timeout:15000});
  const files = await readdir(path.join(storage, '.gemini', 'antigravity', 'conversations'));
  const file = files.find(f => /^[0-9a-f-]{36}\.db$/.test(f));
  assert.ok(file);
  env.LULLABY_CONVERSATION = file.slice(0, -3);
  const app = path.join(env.LOCALAPPDATA, 'Programs', 'Antigravity IDE', 'Antigravity IDE.exe');
  const child = spawn(app, ['--user-data-dir',storage, '--extensions-dir',ext, '--skip-welcome', '--skip-release-notes',
    '--disable-telemetry', '--disable-workspace-trust', '--extensionDevelopmentPath=' + path.resolve(__dirname, '..'),
    root], {env,timeout:80000});
  console.log('Isolated test data:', storage);
  for (const stream of [child.stdout,child.stderr]) stream.on('data', buffer => {
    for (const line of buffer.toString().split('\n')) {
      if (/LULLABY_TEST|AssertionError|ide-smoke.cjs|out.native|Activating extension .*lullaby-test.*failed/i.test(line)) console.log(line.slice(0,350));
    }
  });
  child.once('close', async code => {
    mock.dispose(); provider.close(); console.log('IDE test exit:',code);
    const result = await readFile(path.join(storage,'result.txt'),'utf8').catch(()=>'No driver result');
    console.log('Conversation switches and return:', result);
    process.exitCode = result === 'PASS' && code === 0 ? 0 : 1;
    for (const dir of [root, storage]) {
      await rm(dir, {recursive:true, force:true, maxRetries:3}).catch(()=>console.warn('Temporary test directory busy:',dir));
    }
  });
}
if (require.main === module) launch().catch(err=>{ console.error(err); process.exit(1); });
module.exports = {activate};
