const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { startGateway } = require('../out/gateway');
const { makeProfile, listModels } = require('../out/client');
const { adaptRequest } = require('../out/requests');

const protocolNames = ['anthropic', 'responses'];
const endpoints = { anthropic: '/messages', responses: '/responses' };
const schema = { type:'object', properties:{Path:{type:'string'}}, required:['Path'] };
const tools = [{ type:'function', function:{name:'read_file', description:'read a file', parameters:schema} }];
const messages = [
  {role:'system',content:[{type:'text', text:'instructions'}]},
  {role:'user',content:'read it'}
];

async function fixture(t, handler) {
  const received = [];
  const server = createServer(async (req,res) => {
    let raw = '';
    req.setEncoding('utf8');
    for await (const data of req) raw += data;
    const body = raw ? JSON.parse(raw) : undefined;
    received.push({body,headers:req.headers,url:req.url});
    if (req.method === 'GET') return res.end(JSON.stringify({data:[{id:'example'}]}));
    handler(res, body, received.length);
  });
  server.listen(0, '127.0.0.1');
  await once(server,'listening');
  t.after(() => {server.close(); server.closeAllConnections();});
  const base = `http://127.0.0.1:${server.address().port}/v1`;
  const profiles = protocolNames.map(protocol => makeProfile(undefined, {
    model:`demo-${protocol}`,protocol,key:`key-${protocol}`,base:base+endpoints[protocol]
  }, false));
  const gw = await startGateway([...profiles, {base,key:'legacy',model:'legacy'}]);
  t.after(()=>gw.dispose());
  const post = (protocol, fields = {}) => fetch(gw.env.AGY_LLM_GATEWAY_URL + '/v1/chat/completions', {
    method:'POST', headers:{Authorization:'Bearer '+gw.env.AGY_LLM_GATEWAY_API_KEY},
    body:JSON.stringify({model:'demo-'+protocol,messages,tools,stream:true,stream_options:{include_usage:true},...fields}),
    signal:AbortSignal.timeout(5000)
  });
  return {received,gw,profiles,post,base};
}

function sse(res, events) {
  const bytes = Buffer.from(': ping\r\n\r\n' + events.map(e => `event: ${e.type}\r\ndata: ${JSON.stringify(e)}\r\n\r\n`).join(''));
  const split = bytes.indexOf('中');
  res.setHeader('Content-Type', 'text/event-stream');
  res.write(bytes.subarray(0, split > 0 ? split+1 : 24));
  setImmediate(()=>res.end(bytes.subarray(split > 0 ? split+1 : 24)));
}

function toolEvents(protocol, args, index = 0) {
  const id = `call_${index}`;
  const pieces = [args.slice(0,5),args.slice(5)];
  if (protocol === 'anthropic') return [
    {type:'content_block_start',index,content_block:{type:'tool_use',id,name:'read_file',input:{}}},
    ...pieces.map(partial_json=>({type:'content_block_delta',index,delta:{type:'input_json_delta',partial_json}})),
    {type:'content_block_stop',index}
  ];
  const item = {type:'function_call',id:`fc_${index}`,call_id:id,name:'read_file',arguments:''};
  return [
    {type:'response.output_item.added',output_index:index,item},
    ...pieces.map(delta=>({type:'response.function_call_arguments.delta',output_index:index,item_id:item.id,delta})),
    {type:'response.function_call_arguments.done',output_index:index,arguments:args},
    {type:'response.output_item.done',output_index:index,item:{...item,arguments:args}}
  ];
}

function finish(protocol, tool) {
  return protocol === 'anthropic' ? [
    { type:'message_delta', delta:{stop_reason:tool?'tool_use':'end_turn'}, usage:{output_tokens:7} },
    { type:'message_stop' }
  ] : [{ type:'response.completed', response:{status:'completed',usage:{input_tokens:3,output_tokens:7}} }];
}

function textEvents(protocol) {
  return protocol === 'anthropic' ? [
    {type:'message_start', message:{usage:{input_tokens:3,output_tokens:0}}},
    {type:'content_block_start',index:0,content_block:{type:'text',text:''}},
    {type:'content_block_delta',index:0,delta:{type:'text_delta',text:'中文OK'}},
    {type:'content_block_stop',index:0}
  ] : [
    {type:'response.output_text.delta',output_index:0,content_index:0,delta:'中文OK'},
    {type:'response.output_text.done',output_index:0,content_index:0,text:'中文OK'},
    {type:'response.output_item.done',output_index:0,item:{type:'message',content:[{type:'output_text',text:'中文OK'}]}}
  ];
}

test('catalog and endpoint handling use the selected protocol and only its own credentials', async t => {
  const {profiles,received,base} = await fixture(t);
  for (const profile of profiles) {
    assert.equal(profile.base, base);
    assert.deepEqual(await listModels(profile,AbortSignal.timeout(3000)), ['example']);
  }
  assert.equal(received[0].url, '/v1/models');
  assert.equal(received[0].headers['x-api-key'],'key-anthropic');
  assert.equal(received[0].headers['anthropic-version'],'2023-06-01');
  assert.equal(received[0].headers.authorization,undefined);
  assert.equal(received[1].headers.authorization,'Bearer key-responses');
  assert.equal(received[1].headers['x-api-key'],undefined);
  assert.throws(()=>makeProfile(undefined,{...profiles[0],protocol:'unknown'},false));
  assert.throws(()=>makeProfile(undefined,{...profiles[0],base:base+'/responses'},false));
  const custom = makeProfile(undefined,{...profiles[0],base:'https://proxy.example.org/messages'},false);
  assert.equal(makeProfile(undefined,custom,false).base, 'https://proxy.example.org');
  assert.equal(makeProfile(undefined,{...profiles[0],base:'https://api.anthropic.com'},false).base, 'https://api.anthropic.com/v1');
});

for (const protocol of protocolNames) {
  test(`${protocol} preserves assistant text history and streams a provider JSON fallback`, async t => {
    const {post,received} = await fixture(t, res => {
      res.setHeader('Content-Type','application/json; charset=utf-8');
      res.end(JSON.stringify(protocol==='anthropic' ? {content:[{type:'text',text:'fallback'}],stop_reason:'end_turn'} :
        {status:'completed',output:[{type:'message',content:[{type:'output_text',text:'fallback'}]}]}));
    });
    const r=await post(protocol,{messages:[...messages,{role:'assistant',content:'history'},{role:'user',content:'continue'}]});
    const stream=await r.text();
    assert.match(stream,/"content":"fallback"/);
    assert.match(stream,/data: \[DONE\]/);
    const body=received[0].body;
    if (protocol==='responses') assert.equal(body.input[2].content,'history');
    else assert.equal(body.messages[1].content[0].text,'history');
  });

  test(`${protocol} custom output limits, images and forced tool choice`, () => {
    const profile = makeProfile(undefined,{base:'https://example.org/v1', key:'', model:'image',protocol,maxOutputTokens:1024},false);
    const image = {type:'image_url',image_url:{url:'data:image/png;base64,AAAA'}};
    const req = {model:'image',messages:[{role:'user',content:[image]}],tools,max_tokens:65535,
      tool_choice:{type:'function',function:{name:'read_file'}}};
    const body = JSON.parse(adaptRequest(profile,req,Buffer.alloc(0)).body);
    assert.equal(body.tool_choice.name,'read_file');
    if(protocol==='anthropic') {
      assert.equal(body.max_tokens,1024);
      assert.equal(body.messages[0].content[0].source.data,'AAAA');
    } else {
      assert.equal(body.max_output_tokens,1024);
      assert.equal(body.input[0].content[0].image_url,image.image_url.url);
    }
  });

  test(`${protocol} preserves output length truncation instead of reporting a clean stop`, async t => {
    const {post} = await fixture(t,res=>sse(res,[...textEvents(protocol),...(protocol==='anthropic'
      ? [{type:'message_delta',delta:{stop_reason:'max_tokens'}},{type:'message_stop'}]
      : [{type:'response.incomplete',response:{status:'incomplete',incomplete_details:{reason:'max_output_tokens'}}}])]));
    const r=await post(protocol);
    assert.match(await r.text(), /"finish_reason":"length"/);
  });

  test(`${protocol} streams split UTF-8, parallel calls and usage without duplicate final items`, async t => {
    const {post,received} = await fixture(t, res=>sse(res,[...textEvents(protocol),
      ...toolEvents(protocol,'{"Path":"A"}',1), ...toolEvents(protocol,'{"Path":"B"}',2), ...finish(protocol,true)]));
    const r = await post(protocol,{max_completion_tokens:65535,parallel_tool_calls:false,tool_choice:'required'});
    assert.equal(r.status,200);
    const frames = (await r.text()).trim().split('\n\n');
    assert.equal(frames.pop(),'data: [DONE]');
    const chunks = frames.map(s=>JSON.parse(s.slice(6)));
    const deltas = chunks.flatMap(c=>c.choices).map(c=>c.delta);
    assert.equal(deltas.map(d=>d.content||'').join(''),'中文OK');
    const calls = deltas.flatMap(d=>d.tool_calls || []);
    assert.deepEqual(calls.filter(c=>c.id).map(c=>c.id),['call_1','call_2']);
    for (const i of [0,1]) {
      assert.equal(calls.filter(c=>c.index===i).map(c=>c.function.arguments).join(''), i?'{"Path":"B"}':'{"Path":"A"}');
    }
    assert.equal(chunks.at(-2).choices[0].finish_reason, 'tool_calls');
    assert.equal(chunks.at(-1).usage.total_tokens, 10);
    const [{url,headers,body}] = received;
    assert.equal(url, '/v1'+endpoints[protocol]);
    assert.equal(body.stream_options, undefined);
    if (protocol === 'anthropic') {
      assert.equal(headers['x-api-key'],'key-anthropic');
      assert.equal(headers.authorization, undefined);
      assert.equal(body.system,'instructions');
      assert.equal(body.max_tokens,8192);
      assert.equal(body.tool_choice.type,'any');
      assert.equal(body.tool_choice.disable_parallel_tool_use,true);
      assert.deepEqual(body.tools[0].input_schema,schema);
    } else {
      assert.equal(headers.authorization,'Bearer key-responses');
      assert.equal(body.store,false);
      assert.equal(body.input[0].content[0].text,'instructions');
      assert.equal(body.max_output_tokens,65535);
      assert.equal(body.tools[0].strict,false);
      assert.equal(body.tools[0].name,'read_file');
      assert.equal(body.tool_choice,'required');
    }
  });

  test(`${protocol} converts JSON replies and multiple previous tool outputs`, async t => {
    const {post,received} = await fixture(t, res=>{
      res.setHeader('Content-Type','application/json');
      res.end(JSON.stringify(protocol==='anthropic'
        ? {content:[{type:'text',text:'ok'},{type:'tool_use',name:'read_file',id:'next',input:{Path:'x'}}],stop_reason:'tool_use'}
        : {status:'completed',output:[{type:'message',content:[{type:'output_text',text:'ok'}]},
          {type:'function_call',call_id:'next',id:'fc_other',name:'read_file',arguments:'{"Path":"x"}'}]}));
    });
    const history = [...messages,{role:'assistant',content:null,tool_calls:['a','b'].map(id=>({id,type:'function',function:{name:'read_file',arguments:'{}'}}))},
      ...['a','b'].map(id=>({role:'tool',tool_call_id:id,content:`result ${id}`}))];
    const out = await (await post(protocol,{stream:false,messages:history})).json();
    assert.equal(out.object,'chat.completion');
    const choice = out.choices[0];
    assert.equal(choice.message.content,'ok');
    assert.equal(choice.finish_reason,'tool_calls');
    assert.equal(choice.message.tool_calls[0].id,'next');
    assert.equal(choice.message.tool_calls[0].function.arguments,'{"Path":"x"}');
    const b=received[0].body;
    if (protocol==='anthropic') {
      assert.deepEqual(b.messages.at(-1).content.map(c=>c.tool_use_id),['a','b']);
      assert.deepEqual(b.messages.at(-2).content.map(c=>c.id),['a','b']);
    } else {
      assert.deepEqual(b.input.slice(-4).map(i=>i.call_id),['a','b','a','b']);
      assert.equal(b.input.at(-1).output,'result b');
    }
  });

  test(`${protocol} sanitizes provider errors and rejects missing stream terminators`, async t => {
    const {post}=await fixture(t,(res,_,n)=>{
      if(n===1) return sse(res,[{type:'error',error:{message:'sensitive'}}]);
      sse(res,textEvents(protocol));
    });
    const r=await post(protocol);
    assert.equal(r.status,502);
    assert.doesNotMatch(await r.text(),/sensitive/);
    await assert.rejects(async()=>{const response=await post(protocol);await response.text();});
  });

  test(`${protocol}: actual agy reads a file and returns the result to the model`,
    {skip:!process.env.LULLABY_TEST_AGY,timeout:30000},async t=>{
      const root=await mkdtemp(join(tmpdir(),'lullaby-wire-'));
      t.after(async()=>{try{await rm(root,{recursive:true,force:true,maxRetries:3});}catch(e){if(e.code!=='EBUSY') throw e;}});
      const file=join(root,'example.txt');
      await writeFile(file,'only-in-the-file-9841');
      const {gw,received}=await fixture(t,(res,body,n)=>{
        sse(res,[...(n===1 ? toolEvents(protocol,JSON.stringify({Path:file})) : textEvents(protocol)),...finish(protocol,n===1)]);
      });
      const env={...process.env,HOME:root,USERPROFILE:root,NO_PROXY:'localhost,127.0.0.1',...gw.env};
      const result=await promisify(execFile)(resolve(process.env.LULLABY_TEST_AGY),[
        '--model','demo-'+protocol,'-p','Read example.txt using read_file only.'
      ],{cwd:root,env,timeout:19000});
      assert.match(result.stdout,/中文OK/);
      assert.equal(received.length,2);
      assert.ok(received.every(r=>r.url==='/v1'+endpoints[protocol]));
      const [first,second]=received.map(x=>x.body);
      assert.ok(first.tools.some(tool=>tool.name==='read_file'));
      const output=protocol==='anthropic'?second.messages.flatMap(m=>m.content).find(c=>c.type==='tool_result'):second.input.find(c=>c.type==='function_call_output');
      assert.equal(output.tool_use_id || output.call_id,'call_0');
      assert.match(JSON.stringify(output),/only-in-the-file-9841/);
    });
}
