import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {probe,fixtures,catalog} from './bridge.mjs';

test('真实代理将主对话请求转为本机 OpenAI 请求，再转回 Gemini 流',{skip:!process.env.AGM_SRC},async t=>{
  const entry=join(process.env.AGM_SRC,'dist/proxy.js');
  const log=createRequire(entry)('electron-log');
  log.transports.file.level=false;
  const proxy=await import(entry);
  const dataDirectory=mkdtempSync(join(tmpdir(),'gb-test-'));
  const slow=process.env.GB_SLOW_CHECK==='1';
  let delayed=false;
  const server=probe(fixtures,async ({model,reasoning_effort})=>{
    if(slow&&!delayed){
      delayed=true;
      await new Promise(resolve=>setTimeout(resolve,35000));
    }
    return {role:'assistant',content:'[GravityBridge 本地模拟] '+model+' / '+reasoning_effort};
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{await proxy.stopProxy();server.close()});
  const config=catalog(fixtures,server.address().port);
  writeFileSync(join(dataDirectory,'custom_models.json'),JSON.stringify(config));
  const port=await proxy.startProxy({dataDirectory,allowLanguageServerRouting:false,port:Math.floor(51000+Math.random()*10000)});
  assert.equal(proxy.loadCustomModels().length,config.models.length);
  for (const row of config.models) {
    const model='custom-'+row.effortGroup.id+'-'+row.reasoningEffort;
    const res=await fetch('http://127.0.0.1:'+port+'/v1internal:streamGenerateContent?alt=sse',{
      method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(slow?50000:4000),
      body:JSON.stringify({model,request:{contents:[{role:'user',parts:[{text:'local test'}]}]}})
    });
    const s=await res.text();
    assert.equal(res.status,200,s.slice(0,140));
    assert.ok(s.includes('[GravityBridge 本地模拟] '+row.externalModelName+' / '+row.reasoningEffort),s.slice(0,180));
  }
});
