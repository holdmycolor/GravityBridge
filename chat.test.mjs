import test from 'node:test';
import assert from 'node:assert/strict';
import {chat,prompt,question} from './chat.mjs';
const ask=q=>({role:'user',content:'<USER_REQUEST>\n'+q+'\n</USER_REQUEST>\n<ADDITIONAL_METADATA>private</ADDITIONAL_METADATA>'});
const req=(...messages)=>({model:'gw-4-neon',reasoning_effort:'high',messages:[{role:'system',content:'secret'},...messages]});
test('只传原生问题和本服务已确认的历史，隔离隐藏信息和工具',async()=>{
  const prompts=[];
  const service=chat({connected:()=>true,respond:async r=>{
    prompts.push(prompt(r));assert.equal(r.tools,undefined);
    return {role:'assistant',content:'回答一'};
  }});
  const a=await service.reply(req(ask('你好')));
  await service.reply(req(ask('你好'),a,ask('继续')));
  await service.reply(req(ask('别的问题'),a,ask('新问题')));
  assert.equal(prompts[0],'你好');
  assert.match(prompts[1],/你好.*回答一.*继续/);
  assert.doesNotMatch(prompts[1],/[\r\n]/);
  assert.doesNotMatch(prompts[1],/private|secret/);
  assert.equal(prompts[2],'新问题');
  assert.equal(question({role:'user',content:'summarize title'}),'');
  assert.equal(question(ask('x</USER_REQUEST>y')),'');
});
test('多行输入原样编码，发送前失败不截断上轮历史',async()=>{
  const prompts=[];
  const service=chat({connected:()=>true,respond:async r=>{
    prompts.push(prompt(r));
    if(prompts.length===2)throw Error();
    return {role:'assistant',content:'第一轮'};
  }});
  const q=ask('一\n二'),a=await service.reply(req(q));
  const b=await service.reply(req(q,a,ask('失败')));
  await service.reply(req(q,a,ask('失败'),b,ask('继续')));
  assert.doesNotMatch(prompts[2],/\n|失败/);
  assert.ok(prompts[2].includes('一\\n二')&&prompts[2].includes('第一轮'));
});
test('状态查询、旧命令、离线、忙碌和已许可的不确定请求均不重发',async()=>{
  let online=false,fail,calls=0;
  const service=chat({connected:()=>online,respond:()=>new Promise((_,reject)=>{calls++;fail=reject})});
  const r=req(ask('问题'));
  assert.match((await service.reply(r)).content,/未连接/);
  online=true;
  for(const word of ['GB_STATUS','GB_WEB'])await service.reply(req(ask(word)));
  const first=service.reply(r);
  assert.match((await service.reply(r)).content,/仍在处理/);
  fail(Object.assign(Error(),{uncertain:true}));
  assert.match((await first).content,/不会自动重发/);
  assert.match((await service.reply(r)).content,/未重复发送/);
  assert.equal(calls,1);
});
