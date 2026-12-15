import {spawn} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';

const manual=new Set(['login_needed','verification_needed','outside_origin','wrong_origin']);
export function managedBrowser(agent,{chrome,profile,extension,headless=false,idleMs=900000,
  connectMs=15000,record=()=>{},launch=spawn}){
  if(!chrome||!profile||!extension)throw Error('缺少测试浏览器配置');
  let child,closing,busy=false,closed=false,hold='',timer;
  function status(){
    if(hold)return hold;
    if(closed)return 'closed';
    if(closing)return 'stopping';
    if(!child)return 'idle';
    if(!agent.connected())return busy?'connecting':'disconnected';
    return busy?'busy':'connected';
  }
  function start(){
    const proc=launch(chrome,[...(headless?['--headless=new','--disable-background-networking']:[]),
      '--no-first-run','--disable-sync','--user-data-dir='+profile,
      '--disable-extensions-except='+extension,'--load-extension='+extension,'about:blank'],{stdio:'ignore'});
    child=proc;
    function gone(event){
      if(child!==proc)return;
      child=null;
      agent.disconnect();
      closing?.resolve();
      closing=null;
      record(event);
    }
    proc.once('error',()=>{if(!proc.pid)gone('browser_error');});
    proc.once('exit',()=>gone('browser_exit'));
    record('browser_start');
  }
  function stop(){
    if(!child||closing)return;
    closing=Promise.withResolvers();
    child.kill('SIGTERM');
  }
  async function run(request,signal){
    if(closed||busy||hold)throw Error(hold||'连接不可用');
    busy=true;
    clearTimeout(timer);
    try{
      signal?.throwIfAborted();
      if(child&&!agent.connected())stop();
      if(closing){
        const limit=AbortSignal.timeout(connectMs);
        await Promise.race([closing.promise,new Promise((_,reject)=>
          limit.addEventListener('abort',()=>reject(Error('浏览器退出超时')),{once:true}))]);
      }
      signal?.throwIfAborted();
      if(closed)throw Error('已关闭');
      if(!child)start();
      const deadline=Date.now()+connectMs;
      while(child&&!closed&&!agent.connected()&&Date.now()<deadline)await wait(100,undefined,{signal});
      if(closed||!child||!agent.connected())throw Error('扩展未连接');
      record('connected');
      if(request){
        const watch=setInterval(()=>{
          if(!agent.connected())agent.disconnect();
        },1000);
        try{return await agent.respond(request,signal);}
        finally{clearInterval(watch);}
      }
    }catch(e){
      if(manual.has(e.code))hold=e.code;
      if(e.uncertain){hold='uncertain';record('uncertain');}
      throw e;
    }finally{
      busy=false;
      if(!closed&&!hold&&child)timer=setTimeout(()=>{record('idle_release');stop();},idleMs).unref();
    }
  }
  return {status,respond:run,warm:()=>run(null),close(){
    if(closed)return;
    closed=true;
    clearTimeout(timer);
    agent.close();
    if(!manual.has(hold))stop();
  }};
}
