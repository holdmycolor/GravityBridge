// Disposable Chrome and signed Antigravity test copy. No Gemini host permission.
import {execFileSync,spawn} from 'node:child_process';
import {mkdtempSync,realpathSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {nativeOnce} from './native-once.mjs';
import {catalog,probe} from './bridge.mjs';

const home=realpathSync(mkdtempSync(tmpdir()+'/gb-verify-attached-'));
const app=home+'/GravityBridge Test.app';
const chrome=process.env.GB_TEST_CHROME;
assert.ok(chrome);
execFileSync('cp',['-cR',realpathSync(process.env.GB_TEST_HOME)+'/GravityBridge Test.app',app]);
execFileSync('codesign',['--verify','--deep','--strict',app]);
let page=readFileSync(new URL('fixture.html',import.meta.url),'utf8');
for(const [from,to] of Object.entries({'开启临时对话':'Turn on temporary chat','关闭临时对话':'Turn off temporary chat',
  '打开模式选择器':'Open mode picker, currently Neon','发送':'Send message','思考等级':'Thinking level',
  "effort='高'":"effort='低'","n+' 档'":"({低:'Low Fast and efficient',中:'Medium Balanced depth',高:'High Extra thorough'})[n]",
  "const data=JSON.parse(box.innerText.trim().split('\\n').at(-1));":`if(box.innerText.trim()!=='仅返回 JSON {"answer":"GB_LOCAL_ONLY"}')return;
    const data={messages:[{content:'stale-stop'}],tools:[]};`,
  "'[GravityBridge 本地模拟] '+key":"key==='gw-4-neon / high'?'GB_LOCAL_ONLY':'WRONG'"}))page=page.replaceAll(from,to);
const sent=[];
const site=createServer(async(req,res)=>{
  if(req.url==='/sent'){
    let body='';for await(const part of req)body+=part;
    sent.push(body);res.end();return;
  }
  res.setHeader('Content-Type','text/html;charset=utf-8');res.end(page);
});
site.listen(0,'127.0.0.1');await once(site,'listening');
const url='http://127.0.0.1:'+site.address().port+'/';
const trial=await nativeOnce(home,{attach:true},url);
const groups=[{id:'4-neon',name:'Neon (Local)',levels:['low','medium','high']}];
const server=probe(groups,(request,signal)=>trial.reply(request,signal));
server.listen(0,'127.0.0.1');await once(server,'listening');
let browser,desktop;
try{
  const dir=home+'/.gemini/antigravity';
  mkdirSync(dir,{recursive:true});
  writeFileSync(dir+'/custom_models.json',JSON.stringify(catalog(groups,server.address().port)));
  const profile=home+'/Library/Application Support/GravityBridge Test';
  mkdirSync(profile,{recursive:true});
  writeFileSync(profile+'/app_storage.json','{"ide-install-wizard-shown":"true"}');
  desktop=spawn(app+'/Contents/MacOS/Antigravity',['--user-data-dir='+home+'/profile','--disable-background-networking','--disable-component-update'],
    {env:{HOME:home,CFFIXED_USER_HOME:home,TMPDIR:tmpdir(),PATH:'/usr/bin:/bin:/usr/sbin:/sbin'},stdio:['ignore','pipe','pipe']});
  let port;
  desktop.on('exit',code=>{if(!port)console.log('early exit',code)});
  for(const s of [desktop.stdout,desktop.stderr])s.on('data',b=>{
    port??=String(b).match(/Server listening on http:\/\/127\.0\.0\.1:(\d+)/)?.[1];
  });
  for(let i=0;!port&&desktop.exitCode===null&&i<150;i++)await wait(100);
  assert.ok(port,'test proxy startup');
  const call=async text=>{
    const r=await fetch('http://127.0.0.1:'+port+'/v1internal:streamGenerateContent?alt=sse',{
      method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(20000),
      body:JSON.stringify({model:'custom-gw-4-neon-high',request:{contents:[{role:'user',parts:[{text}]}]}})});
    assert.equal(r.status,200);return r.text();
  };
  assert.match(await call('GB_WEB'),/尚未绑定/);
  const ext=home+'/native-once/Chrome';
  const manifest=JSON.parse(readFileSync(ext+'/manifest.json'));
  assert.ok(manifest.host_permissions.every(h=>h.startsWith('http://127.0.0.1/')));
  browser=spawn(chrome,['--headless=new','--no-first-run','--disable-background-networking','--disable-sync',
    '--user-data-dir='+home+'/chrome','--disable-extensions-except='+ext,'--load-extension='+ext,url],{stdio:'ignore'});
  const status=()=>trial.reply({model:'gw-4-neon',reasoning_effort:'high',messages:[{role:'user',content:'GB_STATUS'}]});
  for(let i=0;i<120&&!(await status()).content.includes('已连接');i++)await wait(100);
  assert.match(await call('GB_STATUS'),/已连接/);
  assert.match(await call('GB_WEB'),/"text"\s*:\s*"GB_LOCAL_ONLY"/);
  assert.match(await call('GB_WEB'),/已结束/);
  assert.deepEqual(sent,['gw-4-neon / high']);
  console.log('PASS desktop proxy > bound English tab > Neon Low to High > one send > SSE > duplicate blocked');
}finally{
  browser?.kill();desktop?.kill();trial.close();server.close();site.close();site.closeAllConnections();
}
