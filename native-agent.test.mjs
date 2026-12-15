import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,symlinkSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {chat} from './chat.mjs';

function fixture(){
  const dir=mkdtempSync(realpathSync(tmpdir())+'/gb-native-');
  const path=dir+'/sample.txt';
  writeFileSync(path,'alpha');
  const tools=['read_file','edit_file','run_command'].map(name=>({type:'function',function:{name,
    parameters:{properties:{Path:{},Target:{},Replacement:{}}}}}));
  const inputs=[],responses=[],messages=[];
  const client=chat({connected:()=>true,respond:async({turns})=>{
    inputs.push(turns[0].content);
    return {content:JSON.stringify(responses.shift())};
  }});
  const send=(...items)=>{messages.push(...items);return client.reply({model:'gw-4-neon',reasoning_effort:'high',tools,messages})};
  const ask=(text='修改 '+path+'\n替换为 beta')=>send({role:'user',content:'<USER_REQUEST>'+('工具：'+text)+'</USER_REQUEST>'});
  const result=(call,content,id=call.tool_calls[0].id)=>send(call,{role:'tool',tool_call_id:id,content});
  return {path,inputs,responses,send,ask,result};
}
const read={tool:'read_file',args:{Path:'sample.txt'}};
const edit={tool:'edit_file',args:{Path:'sample.txt',Target:'alpha',Replacement:'beta'}};
test('原生读取、精确编辑、复查和最终答复关联，同一工具结果不能重放',async()=>{
  const f=fixture();f.responses.push(read,edit,{answer:'复查成功'});
  const a=await f.ask();
  assert.ok(!f.inputs[0].includes(f.path));
  const b=await f.result(a,'alpha');
  assert.deepEqual(JSON.parse(b.tool_calls[0].function.arguments),{...edit.args,Path:f.path});
  writeFileSync(f.path,'beta');
  const c=await f.result(b,'ok');
  assert.equal(c.tool_calls[0].function.name,'read_file');
  assert.match((await f.result(c,'beta')).content,/复查成功/);
  assert.match((await f.result(c,'beta')).content,/停止/);
  assert.equal(f.inputs.length,3);
});
test('拒绝其他路径、命令、未授权修改、符号链接和未知调用 ID',async()=>{
  for(const bad of [{tool:'run_command',args:{}},{tool:'read_file',args:{Path:'other.txt'}},edit]){
    const f=fixture();f.responses.push(bad);
    assert.match((await f.ask('读取 '+f.path)).content,/停止/);
  }
  const f=fixture();symlinkSync(f.path,f.path+'.txt');
  assert.match((await f.ask('读取 '+f.path+'.txt')).content,/停止/);
  assert.equal(f.inputs.length,0);
  f.responses.push(read);
  assert.match((await f.result(await f.ask(),'alpha','other')).content,/停止/);
  assert.equal(f.inputs.length,1);
});
test('原生读取与磁盘不符、拒绝授权、编辑目标重复时停止',async()=>{
  for(const output of ['other','user denied alpha','alpha alpha']){
    const f=fixture();f.responses.push(read,edit);
    if(output==='alpha alpha')writeFileSync(f.path,output);
    assert.match((await f.result(await f.ask(),output)).content,/停止/);
  }
});
test('只读模式可返回摘要，普通问题不因历史工具记录转为编辑',async()=>{
  const f=fixture();f.responses.push(read,{answer:'摘要'},{answer:'普通回答'});
  const a=await f.ask('读取 '+f.path+'\n概括内容');
  assert.equal((await f.result(a,'alpha')).content,'摘要');
  const next=await f.send({role:'user',content:'<USER_REQUEST>讨论一下怎么修改</USER_REQUEST>'});
  assert.equal(next.tool_calls,undefined);
  assert.equal(f.inputs.at(-1),'讨论一下怎么修改');
});
test('未落盘的编辑不能报告成功，读取可能包含密钥的正文时不转发',async()=>{
  const f=fixture();f.responses.push(read,edit);
  const b=await f.result(await f.ask(),'alpha');
  assert.match((await f.result(b,'ok')).content,/磁盘内容与预期不符/);
  const g=fixture();g.responses.push(read);
  writeFileSync(g.path,'api_key=test-placeholder');
  assert.match((await g.result(await g.ask(),'api_key=test-placeholder')).content,/敏感信息/);
  assert.equal(g.inputs.length,1);
});
