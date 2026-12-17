const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { makeProfile, normalizeBase, listModels } = require('../out/client');

const saved = { base: 'https://example.org/v1', model: 'a', key: 'sample' };
const signal = () => AbortSignal.timeout(3000);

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

test('model discovery only performs GET and deduplicates catalog entries', async t => {
  const p = await fixture(t, (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer sample');
    assert.equal(req.method, 'GET');
    assert.equal(req.url, '/v1/models');
    res.end(JSON.stringify({ data: [{id: 'b'}, {id: 'a'}, {id: 'b'}] }));
  });
  assert.deepEqual(await listModels(p, signal()), ['a', 'b']);
});

test('local catalog omits auth and reports an empty model list', async t => {
  const p = await fixture(t, (req, res) => {
    assert.equal(req.headers.authorization, undefined);
    res.end(JSON.stringify({ data: [] }));
  });
  await assert.rejects(listModels({...p, key: ''}, signal()), /模型列表为空/);
});

test('error message omits provider error body', async t => {
  const p = await fixture(t, (_, res) => { res.writeHead(401); res.end('sensitive'); });
  await assert.rejects(listModels(p, signal()), err => /401/.test(err.message) && !err.message.includes('sensitive'));
});
