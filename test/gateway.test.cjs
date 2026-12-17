const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { mkdtemp, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { startGateway } = require('../out/gateway');

async function provider(t, handler) {
  const server = http.createServer(async (req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    for await (const chunk of req) raw += chunk;
    handler(req, res, JSON.parse(raw));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  return `http://127.0.0.1:${server.address().port}/v1`;
}

async function fixture(t, profiles, events = []) {
  const gw = await startGateway(profiles, (event, code) => events.push([event, code]));
  t.after(() => gw.dispose());
  const url = gw.env.AGY_LLM_GATEWAY_URL;
  const call = (model, options = {}) => fetch(url + (model ? '/v1/chat/completions' : '/v1/models'), {
    headers: { authorization: 'Bearer ' + gw.env.AGY_LLM_GATEWAY_API_KEY, 'x-other': 'private' },
    method: model ? 'POST' : 'GET',
    body: model ? JSON.stringify({ model, messages: [{ role: 'user', content: 'hello' }], ...options }) : undefined
  });
  return { gw, url, call };
}

test('native catalog is authenticated, limited to enabled models and does not expose keys', async t => {
  const p = { base: 'https://example.org/v1', model: 'custom/model', key: 'dummy-upstream-key' };
  await assert.rejects(startGateway([p, p]), /重复/);
  const events = [];
  const { gw, url, call } = await fixture(t, [p], events);
  assert.equal((await fetch(url + '/v1/models')).status, 401);
  assert.equal((await call('disabled')).status, 404);
  assert.deepEqual(events.map(([event])=>event), ['modelUnavailable']);
  const catalog = await (await call()).json();
  assert.deepEqual(catalog.data.map(x => x.id), [p.model]);
  assert.ok(!JSON.stringify([gw.env, catalog]).includes(p.key));
  assert.equal(gw.env.AGY_LLM_GATEWAY_TIER_FLASH, p.model);
});

test('OpenAI routing preserves SSE, tool calls, Unicode, paths and separate auth', async t => {
  const calls = [];
  const base = await provider(t, (req, res, json) => {
    calls.push({ headers: req.headers, url: req.url, json });
    res.setHeader('Content-Type', 'text/event-stream');
    res.write('data: 你好\n\n');
    res.end('data: [DONE]\n\n');
  });
  const { call } = await fixture(t, [
    { model: 'alpha', base, key: 'dummy-a' }, { model: 'vendor/beta', base: base + '/other', key: '' }
  ]);
  const extra = { stream: true, tools: [{ type: 'function', function: { name: 'read_file' } }],
    messages: [{ role: 'assistant', tool_calls: [{ id: 'call_a' }] }, { role: 'tool', tool_call_id: 'call_a', content: '回传' }] };
  assert.equal(await (await call('alpha', extra)).text(), 'data: 你好\n\ndata: [DONE]\n\n');
  await (await call('vendor/beta')).text();
  assert.deepEqual(calls[0].json, { model: 'alpha', ...extra });
  assert.equal(calls[0].headers.authorization, 'Bearer dummy-a');
  assert.equal(calls[0].headers['x-other'], undefined);
  assert.equal(calls[1].headers.authorization, undefined);
  assert.equal(calls[1].url, '/v1/other/chat/completions');
});

test('provider errors omit sensitive bodies; stopping cancels active requests', async t => {
  const waiting = Promise.withResolvers();
  const base = await provider(t, (_, res, json) => {
    if (json.stream) return waiting.resolve();
    res.writeHead(401).end('dummy-private-error');
  });
  const { gw, call } = await fixture(t, [{ base, model: 'x', key: '' }]);
  const response = await call('x');
  assert.equal(response.status, 401);
  assert.doesNotMatch(await response.text(), /dummy-private/);
  const inflight = call('x', { stream: true });
  await waiting.promise;
  assert.equal(gw.inFlight, 1);
  gw.dispose();
  await assert.rejects(inflight);
  await assert.rejects(call());
});

test('real agy resumes a single conversation with previous answers across A -> B -> A',
  { skip: !process.env.LULLABY_TEST_AGY, timeout: 45000 }, async t => {
    const root = await mkdtemp(join(tmpdir(), 'lullaby-resume-'));
    t.after(async () => {
      try { await rm(root, { recursive: true, force: true, maxRetries: 3 }); }
      catch (err) { if (err.code !== 'EBUSY') throw err; }
    });
    const { DatabaseSync } = require('node:sqlite');
    const prompts = [];
    const base = await provider(t, (_, res, json) => {
      prompts.push(json.messages);
      const chunk = { id:'test', object:'chat.completion.chunk', model:json.model,
        choices:[{ index:0, delta:{content:`fixture-response-${prompts.length}`}, finish_reason:'stop' }] };
      res.setHeader('Content-Type', 'text/event-stream');
      res.end('data: ' + JSON.stringify(chunk) + '\n\ndata: [DONE]\n\n');
    });
    let id;
    for (const model of ['first-1','other-2','first-1']) {
      const { gw } = await fixture(t, [{ base, model, key:'' }]);
      const env = { ...process.env, HOME:root, USERPROFILE:root, NO_PROXY:'localhost,127.0.0.1', ...gw.env };
      await promisify(execFile)(resolve(process.env.LULLABY_TEST_AGY), [
        '--app_data_dir=antigravity', '--model', model, ...(id ? ['--conversation', id] : []), '-p', id ? 'Continue' : 'Hello'
      ], { cwd:root, env, timeout:12000 });
      const db = new DatabaseSync(join(root,'.gemini','antigravity','conversation_summaries.db'), {readOnly:true});
      const rows = db.prepare('SELECT conversation_id FROM conversation_summaries').all();
      db.close();
      assert.equal(rows.length, 1);
      id ??= rows[0].conversation_id;
      assert.equal(rows[0].conversation_id, id);
      gw.dispose();
    }
    assert.equal(prompts.length, 3);
    assert.match(JSON.stringify(prompts[1]), /fixture-response-1/);
    assert.match(JSON.stringify(prompts[2]), /fixture-response-2/);
  });

// Explicit opt-in: real Antigravity binary with an isolated home and a mock provider.
test('agy discovers two models, executes read_file and returns its result to the selected provider',
  { skip: !process.env.LULLABY_TEST_AGY, timeout: 35000 }, async t => {
    const root = await mkdtemp(join(tmpdir(), 'lullaby-test-'));
    // Windows can keep the CLI's working directory open briefly after it exits.
    t.after(async () => {
      try { await rm(root, { recursive: true, force: true, maxRetries: 5 }); }
      catch (err) { if (err.code !== 'EBUSY') throw err; }
    });
    const file = join(root, 'example.txt');
    await writeFile(file, 'lullaby_fixture_123');
    const calls = [];
    const base = await provider(t, (req, res, json) => {
      calls.push({ json, auth: req.headers.authorization });
      const delta = calls.length > 1 ? { content: 'LULLABY_DONE' } : { tool_calls: [{ index: 0,
        id: 'call_read', type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ Path: file }) } }] };
      const chunk = { id: 'chatcmpl-test', object: 'chat.completion.chunk', created: 1, model: json.model,
        choices: [{ index: 0, delta, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }] };
      res.setHeader('Content-Type', 'text/event-stream');
      res.end('data: ' + JSON.stringify(chunk) + '\n\ndata: [DONE]\n\n');
    });
    const { gw } = await fixture(t, [{ base, model: 'demo-1', key: 'mock-1' }, { base, model: 'demo-2', key: 'mock-2' }]);
    const env = { ...process.env, HOME: root, USERPROFILE: root, NO_PROXY: 'localhost,127.0.0.1', ...gw.env };
    const run = args => promisify(execFile)(resolve(process.env.LULLABY_TEST_AGY), args, { cwd: process.cwd(), env, timeout: 15000 });
    const list = await run(['models']);
    assert.match(list.stdout + list.stderr, /demo-1/);
    assert.match(list.stdout + list.stderr, /demo-2/);
    const result = await run(['--model', 'demo-2', '--add-dir', root, '-p', `Read ${file} using read_file only.`]);
    assert.match(result.stdout, /LULLABY_DONE/);
    assert.equal(calls.length, 2);
    assert.ok(calls.every(c => c.auth === 'Bearer mock-2' && c.json.model === 'demo-2'));
    assert.ok(calls[0].json.tools.some(x => x.function.name === 'read_file'));
    assert.ok(calls[1].json.messages.some(m => m.role === 'tool' && JSON.stringify(m).includes('lullaby_fixture_123')));
  });
