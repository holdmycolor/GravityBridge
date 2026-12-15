import test from 'node:test';
import assert from 'node:assert/strict';
import {webPrompt,parseWebTurn} from './turn.mjs';
import {selectVerified} from './select.mjs';
const tools=[{type:'function',function:{name:'read',parameters:{required:['path'],properties:{path:{}},additionalProperties:false}}}];
test('工具请求仅允许声明的工具和明确的格式',()=>{
  for(const result of [{tool:'unknown',args:{}},{tool:'read',args:{}},{tool:'read',args:{path:'x',extra:true}},
    {tool:'read',args:{path:'x'},answer:'ambiguous'}])
    assert.throws(()=>parseWebTurn(JSON.stringify(result),tools));
  assert.equal(parseWebTurn('{"tool":"read","args":{"path":"x"}}',tools).tool_calls.length,1);
  assert.equal(parseWebTurn('{"answer":"GB_OK"}').content,'GB_OK');
  assert.throws(()=>webPrompt({messages:[{role:'user',content:[{}]}]}));
});
function simulated({locked=false,stuck=false}={}){
  let model='gw-4-neon',level='high';
  return {
    models:async()=>[{model:'gw-4-hydrogen',locked,checked:false}],
    pick:async target=>{model=target.model},
    read:async()=>({selection:{model,level},available:[{levels:['low','medium','high']}]}),
    effort:async target=>{if(!stuck)level=target},
    close:async()=>{}
  };
}
const request={model:'gw-4-hydrogen',reasoning_effort:'medium'};
test('切换模型后覆盖继承的强度',async()=>{
  assert.deepEqual(await selectVerified(simulated(),request),{model:request.model,level:'medium'});
});
test('锁定、无此档位或强度切换未生效时停止',async()=>{
  await assert.rejects(selectVerified(simulated({locked:true}),request));
  await assert.rejects(selectVerified(simulated({stuck:true}),request));
  await assert.rejects(selectVerified(simulated(),{...request,reasoning_effort:'xhigh'}));
});
