import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {relay} from './relay.mjs';
import {probe,fixtures} from './bridge.mjs';
import {once} from 'node:events';

test('对话模式仅接受带有当前随机路径的本机请求',async t=>{
  const service=probe(fixtures,undefined,undefined,'/test-route');
  service.listen(0,'127.0.0.1');
  await once(service,'listening');
  t.after(()=>service.close());
  const base='http://127.0.0.1:'+service.address().port;
  const send=(path,headers={})=>fetch(base+path+'/v1/chat/completions',{
    method:'POST',headers,body:JSON.stringify({model:'gw-'+fixtures[0].id,reasoning_effort:fixtures[0].levels[0]})});
  assert.equal((await send('')).status,404);
  assert.equal((await send('/test-route',{Origin:'https://example.org'})).status,403);
  assert.equal((await send('/test-route')).status,200);
});

test('本机聊天端口拒绝缺失密钥的请求',async t=>{
  const service=probe(fixtures,undefined,'local-only');
  service.listen(0,'127.0.0.1');
  await once(service,'listening');
  t.after(()=>service.close());
  const result=await fetch('http://127.0.0.1:'+service.address().port+'/v1/chat/completions',{method:'POST'});
  assert.equal(result.status,403);
});

test('扩展鉴权、提交后取消、旧回包、用量上限与并发隔离',async t=>{
  const dir=mkdtempSync(tmpdir()+'/gb-relay-')+'/ext';
  const service=await relay(dir,'http://127.0.0.1:12345/',2);
  t.after(()=>service.close());
  const {BASE,AUTH}=JSON.parse(readFileSync(dir+'/worker.js','utf8').split('=')[1].split(';')[0]);
  const rpc=async (op,body={},token=AUTH)=>fetch(BASE+'/'+op,{method:'POST',headers:{
    Origin:'chrome-extension://'+'a'.repeat(32),Authorization:'Bearer '+token},body:JSON.stringify(body)});
  assert.equal((await rpc('next',{},'wrong')).status,403);
  const request={model:'gw-4-neon',reasoning_effort:'low',messages:[{role:'user',content:'test'}]};
  await assert.rejects(service.respond(request));
  const next=rpc('next');
  while(!service.connected())await new Promise(r=>setTimeout(r,10));
  const ctrl=new AbortController();
  const one=service.respond(request,ctrl.signal);
  const {id}=await (await next).json();
  await assert.rejects(service.respond(request));
  assert.ok((await (await rpc('commit',{id})).json()).ok);
  assert.equal((await (await rpc('commit',{id})).json()).ok,false);
  ctrl.abort();
  await assert.rejects(one,{uncertain:true});
  const two=service.respond(request);
  const job=await (await rpc('next')).json();
  assert.equal((await (await rpc('finish',{id})).json()).ok,false);
  await rpc('commit',{id:job.id});
  const failure=assert.rejects(two);
  await rpc('finish',{id:job.id,result:{model:job.model,level:'high',text:'{"answer":"wrong"}'}});
  await failure;
  await assert.rejects(service.respond(request));
});
