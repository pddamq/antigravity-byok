const test = require('node:test');
const assert = require('node:assert/strict');
const { UpdateChecker, compareRelease, releasesUrl } = require('../out/updates');

function setup(t, auto = false) {
  const values = new Map([['lullaby.updates.auto', auto], ['lullaby.updates.checkedAt', Date.now()]]);
  const store = { get: (key, fallback) => values.get(key) ?? fallback, update: async (key, value) => values.set(key, value) };
  const notices = [];
  const checker = new UpdateChecker('0.8.1', store, () => {}, version => notices.push(version));
  t.after(() => checker.dispose());
  return { checker, values, notices };
}

test('compare stable versions numerically and never suggest a downgrade', () => {
  assert.equal(compareRelease('0.9.9', {tag_name:'v0.10.0'}).available, true);
  assert.equal(compareRelease('1.0.0', {tag_name:'0.99.99'}).available, false);
  assert.match(compareRelease('0.8.1', {tag_name:'v0.8.1'}).message, /已是最新/);
  assert.match(compareRelease('0.8.1', {tag_name:'v0.5.0'}).message, /本地版本较新/);
  for (const release of [{tag_name:'v2.0.0-beta'}, {tag_name:'v1.0.0',prerelease:true},
    {tag_name:'v1.0.0',draft:true}, {tag_name:'../other'}, {}]) {
    assert.throws(() => compareRelease('0.8.0', release));
  }
});

test('only a newer release with a matching uploaded GitHub asset can offer a download', () => {
  const name = 'antigravity-byok-1.0.0.vsix';
  const url = `${releasesUrl}/download/v1.0.0/${name}`;
  const release = { tag_name:'v1.0.0',html_url:'https://untrusted.example', assets:[
    { name,state:'uploaded',browser_download_url:'https://untrusted.example/file.vsix' },
    { name,state:'uploaded',browser_download_url:url.replace('/v1.0.0/', '/v0.1.0/') },
    { name,state:'open',browser_download_url:url }
  ] };
  const result = compareRelease('0.9.0', release);
  assert.equal(result.page,`${releasesUrl}/tag/v1.0.0`);
  assert.equal(result.download,undefined);
  release.assets.push({name,state:'uploaded',browser_download_url:url});
  assert.equal(compareRelease('0.9.0', release).download,url);
  assert.equal(compareRelease('1.0.0', release).download,undefined);
});

test('checks share one request, send no credentials and notify once per newer version', async t => {
  const { checker, notices, values } = setup(t, true);
  const fetch = t.mock.method(global,'fetch',async (url, init) => {
    assert.equal(url,'https://api.github.com/repos/pddamq/antigravity-byok/releases/latest');
    assert.deepEqual(Object.keys(init.headers).sort(),['Accept','User-Agent']);
    assert.equal(init.body,undefined);
    return Response.json({tag_name:'v1.0.0'});
  });
  const pending = checker.check();
  assert.equal(checker.state.checking,true);
  await Promise.all([pending,checker.check()]);
  assert.equal(fetch.mock.callCount(),1);
  assert.equal(checker.state.available,true);
  assert.equal(checker.state.checking,false);
  await checker.check();
  assert.deepEqual(notices,['1.0.0']);
  await checker.setAuto(false);
  assert.equal(values.get('lullaby.updates.auto'),false);
});

test('failed requests show a retryable error and never expose server responses', async t => {
  const {checker,notices}=setup(t);
  const mock=t.mock.method(global,'fetch',async()=>new Response('untrusted body',{status:429}));
  await checker.check();
  assert.match(checker.state.message,/限流/);
  assert.equal(checker.state.error,true);
  mock.mock.mockImplementation(async()=>{throw new Error('secret')});
  await checker.check();
  assert.doesNotMatch(checker.state.message,/secret/);
  assert.equal(checker.download,undefined);
  mock.mock.mockImplementation(async()=>Response.json({tag_name:'v1.0.0'}));
  await checker.check();
  assert.equal(checker.state.error,false);
  assert.equal(notices.length,0);
});

test('disposal cancels a pending check and never schedules a new one', async t => {
  const {checker}=setup(t);
  const fetch=t.mock.method(global,'fetch',(_,init)=>new Promise((_,reject)=>{
    init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true});
  }));
  const pending=checker.check();
  checker.dispose();
  await pending;
  await checker.check();
  assert.equal(fetch.mock.callCount(),1);
});
