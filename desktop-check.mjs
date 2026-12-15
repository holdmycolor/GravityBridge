// Run only against the locally signed test copy in a new temp HOME.
import {catalog,probe} from './bridge.mjs';
import {once} from 'node:events';
import {realpathSync,writeFileSync,readFileSync,existsSync,mkdtempSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {webPrompt,parseWebTurn} from './turn.mjs';
import {browserCheck} from './browser-check.mjs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const home=realpathSync(process.argv[2]);
const port=Number(process.argv[3]);
assert.ok(home.startsWith(realpathSync(tmpdir())+'/'));
const executable=home+'/GravityBridge Test.app/Contents/MacOS/Antigravity';
const owners=execFileSync('/usr/sbin/lsof',['-nP','-t','-iTCP:'+port,'-sTCP:LISTEN'],{encoding:'utf8'}).trim().split('\n');
assert.equal(owners.length,1);
assert.equal(execFileSync('ps',['-p',owners[0],'-o','comm='],{encoding:'utf8'}).trim(),executable);
const verified=['Neon','Hydrogen'].map(name=>({id:'4-'+name.toLowerCase(),name:'4 '+name+' (Mock)',levels:['low','medium','high']}));
const file=home+'/.gemini/antigravity/custom_models.json';
const existing=existsSync(file)?JSON.parse(readFileSync(file)):null;
const endpoint=existing?new URL(existing.models[0].apiUrl):null;
if(endpoint) assert.equal(endpoint.hostname,'127.0.0.1');
const browser=process.env.GB_TEST_CHROME?await browserCheck(process.env.GB_TEST_CHROME):null;
const server=probe(verified,(request,signal)=>{
  if(request.messages?.at(-1)?.content==='仅返回 JSON {"answer":"GB_OK"}')
    return parseWebTurn('{"answer":"GB_OK"}');
  if(browser)return browser.respond(request,signal);
  if(!request.tools?.some(t=>t.function?.name==='fixture_read'))
    return {role:'assistant',content:'[GravityBridge 本地模拟] '+request.model+' / '+request.reasoning_effort};
  const {messages,tools}=JSON.parse(webPrompt(request).split('\n').at(-1));
  const result=messages.find(m=>m.role==='tool');
  if(result){
    const original=messages.find(m=>m.tool_calls?.length)?.tool_calls[0];
    assert.ok(original?.id && result.tool_call_id===original.id);
  }
  return parseWebTurn(JSON.stringify(result?{answer:result.content}:{tool:'fixture_read',args:{path:'fixture.txt'}}),tools);
});
server.listen(Number(endpoint?.port||0),'127.0.0.1');
await once(server,'listening');
try {
  const config=catalog(verified,server.address().port);
  if(!existing) writeFileSync(file,JSON.stringify(config),{flag:'wx',mode:0o600});
  async function call(method,body){
    const res=await fetch('http://127.0.0.1:'+port+'/v1internal:'+method,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
      signal:AbortSignal.timeout(18000)
    });
    assert.equal(res.status,200);
    return res.text();
  }
  const menu=JSON.parse(await call('fetchAvailableModels',{}));
  for(const entry of verified){
    const group='custom-gw-'+entry.id;
    const levels=menu.groupedModels?.[group]?.supportedThinkingLevels.map(l=>l.thinkingSuffix);
    assert.deepEqual(levels,entry.levels);
    for(const level of [...levels,'low']){
      const model=group+'-'+level;
      assert.ok(menu.models[model]);
      const response=await call('streamGenerateContent?alt=sse',{model,request:{contents:[{role:'user',parts:[{text:'local mock test'}]}]}});
      assert.ok(response.includes('[GravityBridge 本地模拟] gw-'+entry.id+' / '+level));
      console.log('PASS',model);
    }
  }
  const dir=mkdtempSync(tmpdir()+'/gravitybridge-');
  const replay=await call('streamGenerateContent?alt=sse',{model:'custom-gw-4-neon-low',
    request:{contents:[{role:'user',parts:[{text:'仅返回 JSON {"answer":"GB_OK"}'}]}]}});
  assert.match(replay,/"text"\s*:\s*"GB_OK"/);
  console.log('PASS captured Gemini response replay');
  const marker=randomUUID();
  writeFileSync(dir+'/fixture.txt',marker,{flag:'wx'});
  const tools=[{functionDeclarations:[{name:'fixture_read',description:'Read test file',
    parameters:{type:'OBJECT',properties:{path:{type:'STRING'}},required:['path']}}]}];
  const contents=[{role:'user',parts:[{text:'Read fixture.txt'}]}];
  async function turn(){
    const s=await call('streamGenerateContent?alt=sse',{model:'custom-gw-4-neon-high',request:{contents,tools}});
    return s.split('\n').filter(l=>l.startsWith('data:')&&!l.includes('[DONE]')).flatMap(l=>{
      const obj=JSON.parse(l.slice(5));
      return (obj.response??obj).candidates?.[0]?.content?.parts??[];
    });
  }
  const parts=await turn();
  const calls=parts.filter(p=>p.functionCall);
  assert.equal(calls.length,1);
  const {name,id,args}=calls[0].functionCall;
  assert.equal(name,'fixture_read');
  assert.deepEqual(args,{path:'fixture.txt'});
  const content=readFileSync(dir+'/fixture.txt','utf8');
  contents.push({role:'model',parts:calls},{role:'user',parts:[{functionResponse:{name,id,response:{content}}}]});
  assert.ok((await turn()).some(p=>p.text?.includes(marker)));
  console.log('PASS simulated tool request → temporary file → result linked to call ID');
  if(browser){
    assert.equal(browser.sent.length,11);
    console.log('PASS desktop proxy → extension → fixture → desktop, eight selections + two tool turns');
  }
} finally {server.close();browser?.close()}
