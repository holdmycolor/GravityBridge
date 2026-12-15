import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {probe,catalog,fixtures} from './bridge.mjs';

async function setup(t){
  const server=probe();
  t.after(()=>server.close());
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const {address,port}=server.address();
  assert.equal(address,'127.0.0.1');
  const {models}=catalog(fixtures,port);
  const send=(body,headers={})=>fetch(models[0].apiUrl+'/chat/completions',{
    method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  return {send,models};
}

test('拒绝未知模型、缺失强度、不可用档位与跨站调用',async t=>{
  const {send}=await setup(t);
  for(const [model,reasoning_effort] of [['gw-demo-a'],['gw-demo-b','medium'],['gw-demo-a','xhigh'],['unknown','low']])
    assert.equal((await send({model,reasoning_effort})).status,400);
  assert.equal((await send({model:'gw-demo-a',reasoning_effort:'high'},{Origin:'https://example.org'})).status,403);
});
test('五种组合并行请求，不串档，不回显输入',async t=>{
  const {send}=await setup(t);
  await Promise.all(fixtures.flatMap(m=>m.levels.map(async level=>{
    const model='gw-'+m.id;
    const r=await send({model,reasoning_effort:level,messages:[{role:'user',content:'PRIVATE'}]});
    assert.equal((await r.json()).choices[0].message.content,'[GravityBridge 本地模拟] '+model+' / '+level);
  })));
});
test('上游分组、选择标识、请求参数和 SSE 回包',{skip:!process.env.AGM_SRC},async t=>{
  const {models,send}=await setup(t);
  const source=pathToFileURL(process.env.AGM_SRC+'/src/proxy/');
  const {withEffortGroups,matchesModelSlug,effortGroupConflicts}=await import(new URL('modelCatalog.ts',source));
  const {applyRequestOptions}=await import(new URL('requestOptions.ts',source));
  assert.deepEqual(effortGroupConflicts(models),[]);
  const {groupedModels:g}=withEffortGroups({groupedModels:{native:{}}},models);
  assert.deepEqual(Object.keys(g),['native','custom-gw-demo-a','custom-gw-demo-b']);
  for(const m of fixtures){
    const key='custom-gw-'+m.id;
    assert.deepEqual(g[key].supportedThinkingLevels.map(l=>l.thinkingSuffix),m.levels);
  }
  for(const [id,level] of [['a','high'],['a','medium'],['a','low'],['b','low'],['b','high'],['a','high']]){
    const slug='custom-gw-demo-'+id+'-'+level;
    const rows=models.filter(m=>matchesModelSlug(m,slug,models));
    assert.equal(rows.length,1);
    const req=applyRequestOptions({model:rows[0].externalModelName,stream:true,messages:[]},rows[0],'openai',true);
    assert.equal(req.reasoning_effort,level);
    const response=await send(req);
    assert.equal(response.status,200);
    const frames=(await response.text()).trim().split('\n\n');
    assert.equal(frames.at(-1),'data: [DONE]');
    assert.equal(JSON.parse(frames[0].slice(6)).choices[0].delta.content,'[GravityBridge 本地模拟] gw-demo-'+id+' / '+level);
  }
});
