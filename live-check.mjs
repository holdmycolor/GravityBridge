// Explicit operator-only test. No project files, account details, or CLI prompts enter the request.
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {relay} from './relay.mjs';
import {probe} from './bridge.mjs';
import assert from 'node:assert/strict';
const limit=Number(process.argv[2]);
if(![1,2].includes(limit)||!process.env.GB_TEST_CHROME)throw Error('需指定测试浏览器及授权次数 1 或 2');
const dir=mkdtempSync(tmpdir()+'/gb-live-');
const extension=dir+'/extension';
import {appendFileSync,mkdirSync} from 'node:fs';
const evidence=new URL('./evidence/',import.meta.url);
mkdirSync(evidence,{recursive:true,mode:0o700});
const run=randomUUID();
function record(event,{model,reasoning_effort}){
  appendFileSync(new URL('live-check.jsonl',evidence),
    JSON.stringify({time:new Date().toISOString(),run,event,model,reasoning_effort})+'\n',{mode:0o600});
}
const tests=[['neon','low','GB_NEON_OK'],['hydrogen','medium','GB_HYDROGEN_OK']].slice(0,limit);
const agent=await relay(extension,null,limit,record,({model,reasoning_effort})=>{
  const item=tests.find(([name,level])=>model==='gw-4-'+name&&level===reasoning_effort);
  assert.ok(item);
  return '仅返回 JSON '+JSON.stringify({answer:item[2]});
});
const key=randomUUID();
const allowed=tests.map(([id,,])=>({id:'4-'+id,levels:['low','medium']}));
const server=probe(allowed,agent.respond,key);
server.listen(0,'127.0.0.1');
await once(server,'listening');
const child=spawn(process.env.GB_TEST_CHROME,['--no-first-run','--disable-sync',
  '--user-data-dir='+dir+'/profile','--disable-extensions-except='+extension,'--load-extension='+extension,
  'https://gemini.google.com/app'],{stdio:'ignore'});
let closed=false;
child.on('exit',()=>{closed=true;agent.close()});
child.on('error',()=>{closed=true;agent.close()});
console.log('请先在独立测试窗口登录，再点击扩展 GravityBridge Gemini Web 开始测试。');
try{
  const until=Date.now()+1800000;
  while(!agent.connected()&&!closed&&Date.now()<until)await new Promise(r=>setTimeout(r,500));
  assert.ok(agent.connected()&&!closed,'未连接测试扩展');
  for(const [name,reasoning_effort,expected] of tests){
    const model='gw-4-'+name;
    const messages=[{role:'user',content:'仅返回 JSON '+JSON.stringify({answer:expected})}];
    const res=await fetch('http://127.0.0.1:'+server.address().port+'/v1/chat/completions',{
      method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({model,reasoning_effort,messages}),signal:AbortSignal.timeout(115000)
    });
    assert.equal(res.status,200,'网页验证失败，停止后续测试');
    assert.equal((await res.json()).choices[0].message.content===expected,true,'回答未匹配，停止后续测试');
    record('verified',{model,reasoning_effort});
    console.log('PASS',model,reasoning_effort);
  }
}finally{
  server.close();agent.close();
  child.unref();
  console.log('本机服务已停止。请在独立测试窗口退出测试账号并关闭窗口。');
}
