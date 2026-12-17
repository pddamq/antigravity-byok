// Opt-in smoke test for the bundled Antigravity panel. Never run against a user's workspace.
const path = require('node:path');
const os = require('node:os');
const { mkdtemp, mkdir } = require('node:fs/promises');
const { spawn } = require('node:child_process');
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
  const session = new NativeSession({ workspaceState }, () => {}, async () => '启用');
  for (const model of ['demo-one', 'demo-two']) {
    try {
      await session.start([{id:'test', model, base:'http://127.0.0.1:1/v1', key:''}]);
      assert.match(config().get('serverUrl'), /^http:\/\/127\.0\.0\.1:\d+$/);
      for (let i = 0; i < 60 && !session.state.discovered; i++) await delay(250);
      assert.equal(session.state.discovered, true, session.state.info);
      console.log('LULLABY_TEST model catalog requested', model);
      await delay(2500);
    } finally {
      await session.stop();
      assert.equal(config().inspect('serverUrl').workspaceValue, undefined);
      console.log('LULLABY_TEST setting restored');
      await delay(3000);
    }
  }
}

async function launch() {
  const {startGateway} = require('../out/gateway');
  const root = await mkdtemp(path.join(os.tmpdir(), 'lullaby-smoke-'));
  const storage = await mkdtemp(path.join(os.tmpdir(), 'byok-ide-'));
  const ext = path.join(storage, 'extensions');
  await mkdir(ext);
  let originalCatalog = 0;
  const mock = await startGateway([{model:'initial-model',base:'http://127.0.0.1:1/v1',key:''}], event => {
    if (event === 'catalog') { originalCatalog++; console.log('Initial backend catalog', originalCatalog); }
  });
  const env = {...process.env, ...mock.env, LULLABY_SMOKE_DIR:root};
  for (const k of Object.keys(env)) if (/^(ELECTRON_|VSCODE_|CURSOR_)/i.test(k)) delete env[k];
  const app = path.join(env.LOCALAPPDATA, 'Programs', 'Antigravity IDE', 'Antigravity IDE.exe');
  const child = spawn(app, ['--user-data-dir',storage, '--extensions-dir',ext, '--skip-welcome', '--skip-release-notes',
    '--disable-telemetry', '--disable-workspace-trust', '--extensionDevelopmentPath=' + path.resolve(__dirname, '..'),
    '--extensionTestsPath=' + __filename, root], {env,timeout:55000});
  console.log('Isolated test data:', storage);
  for (const stream of [child.stdout,child.stderr]) stream.on('data', buffer => {
    for (const line of buffer.toString().split('\n')) if (/LULLABY_TEST|AssertionError|Error:|Extension tests|ide-smoke.cjs|out.native/i.test(line)) console.log(line.slice(0,350));
  });
  child.once('exit', code => { mock.dispose(); console.log('IDE test exit:',code); process.exitCode = code ?? 1; });
}
if (require.main === module) launch();
module.exports = {run};
