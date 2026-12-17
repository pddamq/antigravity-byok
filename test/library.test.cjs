const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setImmediate: yieldTurn } = require('node:timers/promises');
const { readLibrary, updateLibrary } = require('../out/library');

function windows(initial) {
  let value = JSON.stringify(initial);
  const scope = randomUUID();
  return [0, 1].map(() => ({
    globalStorageUri: { fsPath: scope },
    secrets: {
      async get() { return value; },
      async store(_, data) { await yieldTurn(); value = data; }
    }
  }));
}

const save = (model, id, key = '') => ({ type: 'save', id, profile: { base: 'https://example.org/v1', model, key }, forget: false });

test('two windows saving at the same time keep both entries and keys', async () => {
  const [a, b] = windows();
  await Promise.all([updateLibrary(a, save('a', undefined, 'key-a')), updateLibrary(b, save('b', undefined, 'key-b'))]);
  const { entries } = await readLibrary(a);
  assert.deepEqual(entries.map(p => [p.model, p.key]).sort(), [['a','key-a'],['b','key-b']]);
  const [first, second] = entries;
  await updateLibrary(a, save('changed', first.id), first);
  await updateLibrary(b, { type: 'select', id: second.id }, second);
  const latest = await readLibrary(b);
  assert.equal(latest.active, second.id);
  assert.equal(latest.entries[0].model, 'changed');
  assert.equal(latest.entries[0].key, first.key);
});

test('a stale edit or deletion cannot overwrite a newer key or resurrect a removed profile', async () => {
  const [a, b] = windows(save('old', undefined, 'key-before').profile);
  const old = (await readLibrary(a)).entries[0];
  const changed = await updateLibrary(b, save('old', old.id, 'key-after'), old);
  assert.equal(changed.conflict, false);
  const remove = { type: 'remove', id: old.id };
  assert.equal((await updateLibrary(a, remove, old)).conflict, true);
  assert.equal((await updateLibrary(a, save('edited', old.id), old)).conflict, true);
  const fresh = (await readLibrary(a)).entries[0];
  assert.equal(fresh.key, 'key-after');
  await updateLibrary(b, remove, fresh);
  assert.equal((await updateLibrary(a, save('edited', old.id), fresh)).conflict, true);
  assert.deepEqual((await readLibrary(a)).entries, []);
});

test('a failed save releases the lock for the other window', async () => {
  const [a, b] = windows();
  a.secrets.store = async () => { throw new Error('unavailable'); };
  await assert.rejects(updateLibrary(a, save('a')), /unavailable/);
  assert.equal((await updateLibrary(b, save('b'))).library.entries[0].model, 'b');
});
