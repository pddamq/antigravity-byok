const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { makeProfile, normalizeBase, chat, listModels } = require('../out/client');

const saved = { base: 'https://example.org/v1', model: 'a', key: 'sample' };
const signal = () => AbortSignal.timeout(3000);
const prompt = [{ role: 'user', content: '你好' }];

async function fixture(t, handler) {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  return { ...saved, base: `http://127.0.0.1:${server.address().port}/v1` };
}

test('normalize URLs and restrict HTTP to loopback', () => {
  assert.equal(normalizeBase('https://example.org/v1/chat/completions/'), saved.base);
  for (const bad of ['http://example.org', 'https://user:pwd@example.org', 'https://example.org/?key=value', 'file:///a']) {
    assert.throws(() => normalizeBase(bad));
  }
});

test('saved key is bound to the exact API base and can be deleted', () => {
  const input = { ...saved, key: '' };
  assert.equal(makeProfile(saved, input, false).key, saved.key);
  assert.equal(makeProfile(saved, input, true).key, '');
  for (const base of ['https://example.org/v2', 'https://other.example.org/v1']) {
    assert.equal(makeProfile(saved, { ...input, base }, false).key, '');
  }
});

test('authenticated model listing and SSE split through a Chinese character', async t => {
  const p = await fixture(t, async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer sample');
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{id: 'b'}, {id: 'a'}, {id: 'b'}] }));
    assert.equal(req.url, '/v1/chat/completions');
    let body = '';
    req.setEncoding('utf8');
    for await (const part of req) body += part;
    assert.deepEqual(JSON.parse(body), { model: 'a', messages: prompt, stream: true });
    const line = text => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\r\n\r\n`;
    const bytes = Buffer.from(': ping\n\n' + line('你') + line('好') + 'data: [DONE]');
    const cut = bytes.indexOf('你') + 1;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(bytes.subarray(0, cut));
    setTimeout(() => res.end(bytes.subarray(cut)), 20);
  });
  assert.deepEqual(await listModels(p, signal()), ['a', 'b']);
  const chunks = [];
  await chat(p, prompt, signal(), text => chunks.push(text));
  assert.deepEqual(chunks, ['你', '好']);
});

test('local JSON response with no key omits Authorization', async t => {
  const p = await fixture(t, (req, res) => {
    assert.equal(req.headers.authorization, undefined);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ choices: [{message: {content: 'ok'}}] }));
  });
  const result = [];
  await chat({...p, key: ''}, prompt, signal(), text => result.push(text));
  assert.deepEqual(result, ['ok']);
});

test('abort cancels a pending stream', async t => {
  const controller = new AbortController();
  const p = await fixture(t, (_, res) => {
    res.write('data: {"choices":[{"delta":{"content":"hello"}}]}\n\n');
  });
  await assert.rejects(chat(p, prompt, AbortSignal.any([controller.signal, signal()]), () => controller.abort()), { name: 'AbortError' });
});

test('error message omits provider error body', async t => {
  const p = await fixture(t, (_, res) => { res.writeHead(401); res.end('sensitive'); });
  await assert.rejects(listModels(p, signal()), err => /401/.test(err.message) && !err.message.includes('sensitive'));
});

test('partial SSE without a completion marker rejects even after text was displayed', async t => {
  const p = await fixture(t, (_, res) => res.end('data: {"choices":[{"delta":{"content":"未完成"},"finish_reason":null}]}\n\n'));
  const chunks = [];
  await assert.rejects(chat(p, prompt, signal(), text => chunks.push(text)), /提前中断/);
  assert.deepEqual(chunks, ['未完成']);
});

test('finish_reason without DONE is complete and trailing usage is retained', async t => {
  const p = await fixture(t, (_, res) => res.end('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: {"choices":[],"usage":{"total_tokens":7}}'));
  const chunks = [];
  await chat(p, prompt, signal(), text => chunks.push(text), tokens => chunks.push(tokens));
  assert.deepEqual(chunks, ['ok', 7]);
});
