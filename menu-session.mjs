// Only the dedicated test desktop can enable the opt-in chat configuration.
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {writeFileSync,mkdirSync,realpathSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {catalog,probe} from './bridge.mjs';
import {nativeOnce,isTestTurn} from './native-once.mjs';
import {chat,prompt} from './chat.mjs';
import {relay} from './relay.mjs';
import {renameSync,copyFileSync,constants} from 'node:fs';
import assert from 'node:assert/strict';
const home=realpathSync(process.argv[2]);
assert.ok(home.startsWith(realpathSync(tmpdir())+'/gb-verify-'));
const app=home+'/GravityBridge Test.app';
execFileSync('codesign',['--verify','--deep','--strict',app]);
const live=process.argv[3]==='--attach'&&existsSync(home+'/chat-enabled');
const prefix=live?'/'+randomUUID():'';
const available=['Neon','Hydrogen'].map(name=>({name:live?name:name+' (Mock)',id:'4-'+name.toLowerCase(),levels:['low','medium','high']}));
let trial;
const server=probe(available,async (request,signal)=>{
  const {model,reasoning_effort}=request;
  console.log('RECEIVED',model,reasoning_effort);
  const result=await trial?.reply(request,signal);
  if(result)return result;
  if(live)return {role:'assistant',content:'网页服务尚未就绪，未发送。'};
  if(isTestTurn(request,'GB_STATUS')||isTestTurn(request))
    return {role:'assistant',content:'当前仅启用本机模拟，未发送到 Gemini 网页。'};
  return {role:'assistant',content:'[GravityBridge 本机测试] '+model+' / '+reasoning_effort};
},undefined,prefix);
const profile=home+'/Library/Application Support/GravityBridge Test';
const config=home+'/.gemini/antigravity';
for(const folder of [profile,config])mkdirSync(folder,{recursive:true,mode:0o700});
const save=(file,value)=>writeFileSync(file,JSON.stringify(value),{flag:'wx',mode:0o600});
const file=config+'/custom_models.json';
let port=0;
if(existsSync(file)){
  const {models}=JSON.parse(readFileSync(file,'utf8'));
  port=Number(new URL(models[0].apiUrl).port);
  assert.ok(port>1024&&port<65536);
  const expected=catalog(available,port).models;
  assert.deepEqual(models.map(m=>m.name),expected.map(m=>m.name));
  const base=expected[0].apiUrl;
  assert.ok(models.every(m=>m.apiUrl===base||(live&&m.apiUrl===models[0].apiUrl&&
    new URL(m.apiUrl).origin===new URL(base).origin&&/^\/[a-f0-9-]{36}\/v1$/.test(new URL(m.apiUrl).pathname))));
}
server.listen(port,'127.0.0.1');
await once(server,'listening');
if(!existsSync(profile+'/app_storage.json'))save(profile+'/app_storage.json',{'ide-install-wizard-shown':'true'});
if(!existsSync(file))save(file,catalog(available,server.address().port));
if(live){
  const dir=fileURLToPath(new URL('./evidence/native-once/Chrome',import.meta.url));
  const resume=JSON.parse(readFileSync(dir+'/manifest.json','utf8')).version==='0.4.0';
  const staged=dir+'.next';
  const agent=await relay(resume?dir:staged,null,Infinity,event=>console.log('CHAT',event),prompt,false,false,resume,true);
  if(!resume){
    if(existsSync(dir+'.once'))throw Error('原扩展已归档，停止重复升级');
    renameSync(dir,dir+'.once');
    try{renameSync(staged,dir)}catch(e){renameSync(dir+'.once',dir);throw e}
  }
  trial=chat(agent,event=>console.log('CHAT',event));
  if(!existsSync(file+'.before-chat'))copyFileSync(file,file+'.before-chat',constants.COPYFILE_EXCL);
  const settings=catalog(available,port);
  for(const model of settings.models)model.apiUrl=model.apiUrl.replace('/v1',prefix+'/v1');
  const temp=file+'.'+randomUUID();
  save(temp,settings);
  renameSync(temp,file);
}else if(process.argv[3]==='--attach'){
  const folder=fileURLToPath(new URL('./evidence',import.meta.url));
  mkdirSync(folder,{mode:0o700,recursive:true});
  try{trial=await nativeOnce(folder,{attach:true,resume:true})}
  catch(error){
    console.warn('ATTACH_BLOCKED',error.code||'invalid_extension');
    trial={close(){},async reply(request){
      if(isTestTurn(request,'GB_STATUS')||isTestTurn(request))
        return {role:'assistant',content:'无法恢复扩展连接，请检查已有测试记录、扩展版本和端口。未发送。'};
    }};
  }
}else if(existsSync(home+'/one-shot.json')&&!existsSync(home+'/native-once'))
  trial=await nativeOnce(home,JSON.parse(readFileSync(home+'/one-shot.json','utf8')));
const child=spawn(app+'/Contents/MacOS/Antigravity',['--user-data-dir='+home+'/profile','--disable-background-networking','--disable-component-update'],
  {env:{HOME:home,CFFIXED_USER_HOME:home,TMPDIR:process.env.TMPDIR,PATH:'/usr/bin:/bin:/usr/sbin:/sbin'},stdio:['ignore','pipe','pipe']});
for(const stream of [child.stdout,child.stderr]) stream.on('data',data=>{
  const msg=String(data);
  if(msg.includes('[Proxy] Server listening'))console.log('PROXY_READY');
  if(msg.includes('Intercepting fetchAvailableModels'))console.log('CATALOG_REQUEST');
});
child.on('exit',()=>{trial?.close();server.close()});
process.once('SIGTERM',()=>child.kill());
