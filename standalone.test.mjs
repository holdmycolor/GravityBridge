import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {start,localCall,models,levels} from './standalone.mjs';
import {setTimeout as delay} from 'node:timers/promises';

test('独立服务仅用本地模拟扩展验证六档、并发拒绝、重连和互斥',async t=>{
  const dir=mkdtempSync(tmpdir()+'/gb-ipc-');
  const options={socketPath:dir+'/gb.sock',directory:dir+'/Chrome'};
  const call=body=>localCall(body,AbortSignal.timeout(4000),options.socketPath);
  let close=await start({...options,resume:false});
  t.after(()=>close());
  assert.equal(statSync(options.socketPath).mode&0o777,0o600);
  assert.deepEqual(await call({}),{busy:false,connected:false});
  await assert.rejects(start(options),{code:'EADDRINUSE'});
  const header=readFileSync(options.directory+'/worker.js','utf8').split('\n',1)[0];
  const {BASE,AUTH}=JSON.parse(header.slice(header.indexOf('=')+1,-1));
  const send=async(op,body={})=>(await fetch(BASE+'/'+op,{method:'POST',headers:{
    Authorization:'Bearer '+AUTH,Origin:'chrome-extension://'+'a'.repeat(32)
  },body:JSON.stringify(body)})).json();
  assert.ok((await call({model:'auto',level:'low',prompt:'test'})).error);
  for(const model of models)for(const level of levels){
    const waiting=send('next');
    for(let i=0;i<30&&!(await call({})).connected;i++)await delay(10);
    const body={model,level,prompt:'test'};
    const reply=call(body);
    const job=await waiting;
    assert.equal(job.model,'gw-4-'+model);
    assert.equal(job.reasoning_effort,level);
    assert.equal(job.prompt,'test');
    assert.ok((await call(body)).error);
    const id=job.id;
    assert.equal((await send('commit',{id})).ok,true);
    assert.equal((await send('commit',{id})).ok,false);
    await send('finish',{id,result:{model:job.model,level,text:'ok'}});
    assert.deepEqual(await reply,{answer:'ok',model,level});
  }
  close();
  close=await start(options);
  assert.deepEqual(await call({}),{busy:false,connected:false});
});
