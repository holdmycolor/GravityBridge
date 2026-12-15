// Isolated tool experiment. No user project, shell, or arbitrary path is exposed.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {appendFileSync,closeSync,constants as fs,openSync,readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {catalog,probe} from './bridge.mjs';
import {parseWebTurn,webPrompt} from './turn.mjs';

const live=process.argv[2]==='--live';
assert.ok(live||process.argv[2]==='--mock');
const entry=join(process.env.AGM_SRC,'dist/proxy.js');
createRequire(entry)('electron-log').transports.file.level=false;
const proxy=await import(entry);
const dir=mkdtempSync(join(tmpdir(),'gb-sandbox-'));
const path='sample.txt',file=join(dir,path);
const seed=randomUUID().slice(0,8),expected='done-'+seed;
const declarations=['sample_read','sample_write'].map((name,i)=>({
  name,description:i?'将 content 写入 sample.txt':'读取 sample.txt',
  parameters:{type:'OBJECT',properties:{path:{type:'STRING'},...(i?{content:{type:'STRING'}}:{})},required:i?['path','content']:['path']}
}));
const goal='请用工具读取 sample.txt，给文件原内容加前缀 done- 后写回，再调用读取工具复查。复查成功后只在 answer 字段写入复查所得的完整内容。每次只请求一个工具。';
const contents=[{role:'user',parts:[{text:goal}]}];
const available=[{id:'4-neon',name:'Neon',levels:['high']}];
const history=[],seen=new Set();
const key=randomUUID();
const report=live?new URL('./evidence/tool-lab-'+randomUUID()+'.jsonl',import.meta.url):join(dir,'events.jsonl');
function event(step,data={}){
  const row={step,...data};
  appendFileSync(report,JSON.stringify(row)+'\n',{mode:0o600});
  console.log(step,JSON.stringify(data));
}
const config=live?JSON.parse(readFileSync(join(process.env.GB_TEST_HOME,'.gemini/antigravity/custom_models.json'))):null;
async function ask(prompt){
  const route=config.models.find(m=>m.externalModelName==='gw-4-neon'&&m.reasoningEffort==='high');
  const url=new URL(route.apiUrl+'/chat/completions');
  assert.equal(url.hostname,'127.0.0.1');assert.equal(url.protocol,'http:');
  const r=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(116000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify({model:'gw-4-neon',reasoning_effort:'high',
    messages:[{role:'user',content:'<USER_REQUEST>'+prompt+'</USER_REQUEST>'}]})});
  assert.equal(r.status,200);
  return (await r.json()).choices[0].message.content;
}
const plan=['sample_read','sample_write','sample_read'];
let requests=0;
const server=probe(available,async request=>{
  const i=requests++;
  assert.equal(i,history.length);assert.ok(i<=3);
  assert.deepEqual(request.tools.map(t=>t.function.name).sort(),['sample_read','sample_write']);
  const messages=request.messages;
  assert.equal(messages.length,1+2*i);
  assert.equal(messages[0].content,goal);
  for(const [j,item] of history.entries()){
    const call=messages[j*2+1].tool_calls[0],result=messages[j*2+2];
    assert.equal(call.id,item.id);assert.equal(call.function.name,item.name);
    assert.equal(result.role,'tool');assert.equal(result.tool_call_id,item.id);
    assert.deepEqual(JSON.parse(result.content),{content:item.content});
  }
  event('proxy_request',{round:i+1,linkedResults:i});
  const mock=i===3?{answer:expected}:{tool:plan[i],args:i===1?{path,content:expected}:{path}};
  const raw=live?await ask(webPrompt(request).replaceAll('\n',' ')):JSON.stringify(mock);
  let result;
  try{result=parseWebTurn(raw,request.tools)}catch{
    event('rejected',{reason:/未发送|未能确认|未连接|仍在处理/.test(raw)?'web_unavailable':'invalid_response'});
    throw Error('tool response rejected');
  }
  return result;
},key);
writeFileSync(file,seed,{flag:'wx',mode:0o600});
server.listen(0,'127.0.0.1');
await once(server,'listening');
try{
  const settings=catalog(available,server.address().port);
  settings.models[0].apiKey=key;
  writeFileSync(join(dir,'custom_models.json'),JSON.stringify(settings),{mode:0o600});
  const port=await proxy.startProxy({dataDirectory:dir,allowLanguageServerRouting:false,port:Math.floor(51000+Math.random()*10000)});
  event('start',{live,project:dir});
  for(let i=0;i<4;i++){
    const res=await fetch('http://127.0.0.1:'+port+'/v1internal:streamGenerateContent?alt=sse',{
      method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(120000),
      body:JSON.stringify({model:'custom-gw-4-neon-high',request:{contents,tools:[{functionDeclarations:declarations}]}})});
    assert.equal(res.status,200);
    const parts=(await res.text()).split('\n').filter(l=>l.startsWith('data:')&&!l.includes('[DONE]')).flatMap(l=>{
      const obj=JSON.parse(l.slice(5));
      return (obj.response??obj).candidates?.[0]?.content?.parts??[];
    });
    const calls=parts.filter(p=>p.functionCall);
    if(i===3){
      assert.equal(calls.length,0);
      assert.equal(parts.map(p=>p.text||'').join('').trim(),expected);
      assert.equal(readFileSync(file,'utf8'),expected);
      event('verified',{answer:expected,uniqueCalls:seen.size});
      break;
    }
    assert.equal(calls.length,1);
    const {name,id,args}=calls[0].functionCall;
    assert.equal(name,plan[i]);
    assert.ok(id&&!seen.has(id));seen.add(id);
    assert.deepEqual(args,i===1?{path,content:expected}:{path});
    let content;
    if(name==='sample_write'){
      assert.equal(readFileSync(file,'utf8'),seed);
      const fd=openSync(file,fs.O_WRONLY|fs.O_TRUNC|fs.O_NOFOLLOW);
      try{writeFileSync(fd,args.content)}finally{closeSync(fd)}
      content='ok';
    }else content=readFileSync(file,'utf8');
    history.push({name,id,content});
    event('executed',{name,id,content});
    contents.push({role:'model',parts:calls},{role:'user',parts:[{functionResponse:{name,id,response:{content}}}]});
  }
}finally{
  await proxy.stopProxy();server.close();
}
