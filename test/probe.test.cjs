const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { probeModel, ProbeCache } = require('../out/probe');

const signal = () => AbortSignal.timeout(4000);
async function fixture(t, handler) {
  const calls = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    calls.push({ body, path: req.url, headers: req.headers });
    handler(res, body, calls.length);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  return { calls, profile: { model:'probe-fixture', base:`http://127.0.0.1:${server.address().port}/v1`, key:'mock-key' } };
}

function stream(res, frames) {
  res.setHeader('Content-Type','text/event-stream');
  for (const frame of frames) res.write(`data: ${JSON.stringify(frame)}\r\n\r\n`);
  res.end('data: [DONE]\n\n');
}

function chatCall(body) {
  const nonce = body.messages[0].content.match(/nonce "([a-f0-9]+)"/)[1];
  const tool = {index:0,type:'function',id:'call-test',function:{name:'lullaby_check',arguments:'{"nonce":'}};
  return [{choices:[{delta:{tool_calls:[tool]}}]},
    {choices:[{delta:{tool_calls:[{index:0,function:{arguments:`"${nonce}"}`}}]},finish_reason:'tool_calls'}]}];
}

for (const protocol of ['chat','anthropic','responses']) {
  test(`${protocol}: actual adapters and authentication verify a two-turn streamed function call`, async t => {
    const { calls,profile } = await fixture(t, (res,body,n) => {
      const instructions = protocol === 'anthropic' ? body.messages[0].content[0].text :
        protocol === 'responses' ? body.input[0].content[0].text : body.messages[0].content;
      const nonce = instructions.match(/nonce "([a-f0-9]+)"/)[1];
      const last = (body.messages || body.input).at(-1);
      const code = n === 2 ? JSON.parse(protocol === 'anthropic' ? last.content[0].content :
        protocol === 'responses' ? last.output : last.content).code : '';
      if(protocol === 'chat') return stream(res, n === 1 ? chatCall(body) : [
        {choices:[{ delta:{content:code},finish_reason:'stop' }]},{choices:[],usage:{completion_tokens:12}}
      ]);
      if(protocol === 'anthropic') return stream(res, [
        {type:'message_start', message:{usage:{input_tokens:1}}},
        {type:'content_block_start',index:0,content_block:n===1 ? {type:'tool_use',id:'call-test',name:'lullaby_check',input:{nonce}} : {type:'text',text:code}},
        {type:'content_block_stop',index:0},
        {type:'message_delta',delta:{stop_reason:n===1?'tool_use':'end_turn'},usage:{output_tokens:12}},
        {type:'message_stop'}
      ]);
      stream(res, [{type:'response.completed', response:{status:'completed',usage:{output_tokens:12},output:[n===1 ?
        {type:'function_call',call_id:'call-test',name:'lullaby_check',arguments:JSON.stringify({nonce})} :
        {type:'message',content:[{type:'output_text',text:code}]}]}}]);
    });
    const result = await probeModel({...profile, protocol},signal());
    assert.equal(result.status,'agent',result.detail);
    assert.equal(result.stream,true);
    assert.ok(result.firstMs >= 0 && result.tokensPerSecond > 0);
    assert.equal(calls.length,2);
    const expected = {chat:'/v1/chat/completions',anthropic:'/v1/messages',responses:'/v1/responses'}[protocol];
    for(const {body,headers,path} of calls) {
      assert.equal(path,expected);
      assert.equal(body.tools.length,1);
      assert.equal(body.tools[0].name || body.tools[0].function.name,'lullaby_check');
      assert.equal(body.max_tokens ?? body.max_completion_tokens ?? body.max_output_tokens,256);
      assert.equal(body.stream,true);
      assert.equal(protocol==='anthropic'?headers['x-api-key']:headers.authorization,protocol==='anthropic'?'mock-key':'Bearer mock-key');
    }
    assert.match(JSON.stringify(calls[1].body),/call-test/);
    assert.doesNotMatch(JSON.stringify(result),/mock-key|call-test|nonce/);
  });
}

test('text instead of tool call is not an Agent pass; provider output is not leaked',async t=>{
  const {profile,calls}=await fixture(t,res=>stream(res,[{choices:[{delta:{content:'private reply'},finish_reason:'stop'}]}]));
  const result=await probeModel(profile,signal());
  assert.equal(result.status,'text');
  assert.equal(calls.length,1);
  assert.doesNotMatch(result.detail,/private/);
});

test('fake tool result or unrequested tool cannot pass',async t=>{
  const {profile,calls}=await fixture(t,(res,body,n)=>{
    if(n===1) return stream(res,chatCall(body));
    if(n===2) return stream(res,[{choices:[{delta:{content:'ok'},finish_reason:'stop'}]}]);
    const frames=chatCall(body);
    frames[0].choices[0].delta.tool_calls[0].function.name='run_command';
    stream(res,frames);
  });
  assert.equal((await probeModel(profile,signal())).status,'partial');
  assert.equal((await probeModel(profile,signal())).status,'partial');
  assert.equal(calls.length,3);
});

test('non-streaming tool round trip is flagged separately',async t=>{
  const {profile}=await fixture(t,(res,body,n)=>{
    res.setHeader('Content-Type','application/json');
    const nonce = body.messages[0].content.match(/nonce "([a-f0-9]+)"/)[1];
    const message=n===1?{tool_calls:[{id:'a',function:{name:'lullaby_check',arguments:JSON.stringify({nonce})}}]}:
      {content:JSON.parse(body.messages.at(-1).content).code};
    res.end(JSON.stringify({choices:[{message}]}));
  });
  const result=await probeModel(profile,signal());
  assert.equal(result.status,'partial');
  assert.match(result.detail,/SSE/);
});

test('authentication failures are sanitized and cancellation stops before a second call',async t=>{
  const started=Promise.withResolvers();
  const {profile,calls}=await fixture(t,(res,_,n)=>{
    if(n===1) return res.writeHead(401).end('sensitive');
    started.resolve();
  });
  const result=await probeModel(profile,signal());
  assert.equal(result.status,'error');
  assert.match(result.detail,/401/);
  assert.doesNotMatch(result.detail,/sensitive/);
  const abort=new AbortController();
  const pending=probeModel(profile,abort.signal);
  await started.promise;
  abort.abort();
  await assert.rejects(pending,{name:'AbortError'});
  assert.equal(calls.length,2);
});

test('cache respects key, protocol, model, endpoint, output cap and different expiration times',async()=>{
  const store=new Map();
  const cache=new ProbeCache({get:key=>store.get(key),store:(key,value)=>store.set(key,value),delete:key=>store.delete(key)});
  const profile={id:'saved-1',model:'x',base:'https://example.org/v1',key:'mock-private-key'};
  const result={status:'agent',detail:'ok',stream:true,checkedAt:Date.now()-3600000};
  await cache.put(profile,result);
  assert.deepEqual(await cache.get(profile),result);
  assert.doesNotMatch([...store.values()].join(''),/mock-private-key/);
  for(const change of [{key:'y'},{model:'z'},{base:'https://other.example.org/v1'},{protocol:'responses'},{maxOutputTokens:100}]) {
    assert.equal(await cache.get({...profile,...change}),undefined);
  }
  await cache.put(profile,{...result,status:'text'});
  assert.equal(await cache.get(profile),undefined);
  await cache.put(profile,{...result,checkedAt:Date.now()-86400000});
  assert.equal(await cache.get(profile),undefined);
  await cache.remove(profile);
  assert.equal(store.size,0);
});
