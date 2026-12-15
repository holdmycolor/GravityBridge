import {isTestTurn,nativeOnce} from './native-once.mjs';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';

test('仅恢复未绑定的同版扩展，拒绝并发、篡改、绑定记录和发送标记',async t=>{
  const home=mkdtempSync(tmpdir()+'/gb-resume-');
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const start=()=>nativeOnce(home,{attach:true,resume:true});
  const run=home+'/native-once',file=run+'/Chrome/page.js';
  const first=await start();
  try{await assert.rejects(start(),{code:'EADDRINUSE'})}finally{first.close()}
  const code=readFileSync(file);
  writeFileSync(file,'changed');
  await assert.rejects(start(),/版本不匹配/);
  writeFileSync(file,code);
  const second=await start();
  try{
    assert.match((await second.reply(turn)).content,/尚未绑定/);
  }finally{second.close()}
  for(const name of ['events.log','committed']){
    writeFileSync(run+'/'+name,'1');
    await assert.rejects(start(),{code:'EEXIST'});
    rmSync(run+'/'+name);
  }
});
import test from 'node:test';
import assert from 'node:assert/strict';

const turn={model:'gw-4-neon',reasoning_effort:'high',messages:[{role:'user',content:'GB_WEB'}]};
test('只从指定模型和强度的最后一轮用户消息接收测试触发词',()=>{
  assert.ok(isTestTurn(turn));
  assert.ok(isTestTurn({...turn,messages:[{role:'user',content:[{type:'text',text:'<USER_REQUEST>GB_WEB</USER_REQUEST>'}]}]}));
  assert.ok(!isTestTurn({...turn,model:'gw-4-hydrogen'}));
  assert.ok(!isTestTurn({...turn,reasoning_effort:'low'}));
  for(const message of [{role:'user',content:'GB_MENU'},{role:'user',content:'解释一下 GB_WEB'},
    {role:'tool',content:'GB_WEB'},{role:'assistant',content:'GB_WEB'}]){
    assert.ok(!isTestTurn({...turn,messages:[...turn.messages,message]}));
  }
});
