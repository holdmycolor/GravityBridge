import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {webPrompt,parseWebTurn} from './turn.mjs';

export async function relay(directory,fixture,limit=1,record=()=>{},format=webPrompt,autoConnect=false,attach=false,resume=false,chat=false){
  if(attach&&(limit!==1||autoConnect))throw Error('绑定标签页仅支持手动单次测试');
  const target=fixture||'https://gemini.google.com/app';
  if(fixture&&!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(fixture))throw Error('仅允许本地测试页');
  let token=randomUUID(),port=0;
  if(resume){
    if((!attach&&!chat)||fixture)throw Error('仅可恢复正式网页扩展');
    const header=readFileSync(join(directory,'worker.js'),'utf8').split('\n',1)[0];
    const cfg=JSON.parse(header.slice(header.indexOf('=')+1,-1));
    port=Number(new URL(cfg.BASE).port);
    if(!Number.isInteger(port)||port<1024||cfg.BASE!=='http://127.0.0.1:'+port||
      !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(cfg.AUTH))throw Error('扩展配置无效');
    token=cfg.AUTH;
  }
  let pending,remaining=limit,online=0;
  const server=createServer(async(req,res)=>{
    const reply=(obj,code=200)=>res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(obj));
    if(req.method!=='POST'||req.headers.host!==server.address().address+':'+server.address().port||
      req.headers.authorization!=='Bearer '+token||!/^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin||''))return reply({},403);
    try{
      let data='';
      req.setEncoding('utf8');
      for await(const part of req){data+=part;if(data.length>1048576)return reply({},413);}
      const {id,result,stage}=JSON.parse(data);
      if(req.url==='/next'){
        if(attach&&!online)record('bound');
        online=Date.now();
        for(let i=0;i<80&&!res.destroyed&&server.listening;i++){
          if(pending&&!pending.taken){pending.taken=true;return reply(pending.job);}
          await new Promise(r=>setTimeout(r,100));
        }
        return reply({});
      }
      if(!pending||id!==pending.job.id||!pending.taken)return reply({ok:false});
      if(req.url==='/stage'&&pending.sent&&['generating','answer_visible','multiple_blocks','answer_candidate','answer_root','actions_visible','settled','settled_with_actions','capture_timeout','observer_ready','document_changed'].includes(stage)){
        record(stage,pending.job);
        return reply({ok:true});
      }
      if(req.url==='/heartbeat'){
        online=Date.now();
        return reply({ok:true});
      }
      if(req.url==='/submitted'&&pending.sent){
        online=Date.now();
        record('send_clicked',pending.job);
        return reply({ok:true});
      }
      if(req.url==='/commit'){
        online=Date.now();
        if(!remaining||pending.sent||Date.now()>pending.job.deadline)return reply({ok:false});
        record('send_permitted',pending.job);
        remaining--;pending.sent=true;return reply({ok:true});
      }
      if(req.url==='/finish'){
        const {job,sent}=pending;
        if(!sent||result?.model!==job.model||result?.level!==job.reasoning_effort||!result?.text){
          const known=['controls_missing','wrong_origin','outside_origin','login_needed','editor_missing','picker_missing','tab','create_tab','load_tab','inject','prepare','capture','tab_access','tab_closed','网页等待超时','非空会话','写入失败','发送条件已改变','网页菜单未就绪','模型不可用','模型切换未生效','思考等级不可用','无法辨认网页菜单项','无法确认当前网页模型','请打开并核对思考等级'];
          const reason=known.includes(result?.error)||result?.error==='verification_needed'?result.error:'validation_failed';
          record((sent?'after_commit:':'before_commit:')+reason,job);
          pending.done(Object.assign(Error('网页回包校验失败'),{code:reason}));
        }
        else {
          record('response_received',job);
          pending.done(null,result.text);
        }
        return reply({ok:true});
      }
      reply({},404);
    }catch{reply({},400);}
  });
  server.listen(port,'127.0.0.1');
  await once(server,'listening');
  try{
  const base='http://127.0.0.1:'+server.address().port;
  const source=name=>readFileSync(new URL(name,import.meta.url),'utf8');
  const code=['web-menu.mjs','select.mjs','capture.mjs','browser-turn.mjs'].map(file=>source(file)
    .replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n');
  if(!resume)mkdirSync(directory,{mode:0o700});
  const output=(name,data)=>{
    if(!resume)return writeFileSync(join(directory,name),data,{flag:'wx',mode:0o600});
    if(readFileSync(join(directory,name),'utf8')!==data)throw Error('扩展版本不匹配，不能恢复');
  };
  output('manifest.json',JSON.stringify({manifest_version:3,name:'GravityBridge '+(fixture?'Local test':'Gemini Web'),version:chat?'0.4.0':'0.3.0',
    permissions:['scripting'],host_permissions:[...new Set(['http://127.0.0.1/*',new URL(target).protocol+'//'+new URL(target).hostname+'/*'])],
    background:{service_worker:'worker.js'},action:{default_title:'GravityBridge 连接本机服务'}}));
  output('page.js','(()=>{'+code+'\n globalThis.gravityTurn=browserTurn;})();');
  output('worker.js','const {BASE,AUTH,TARGET,TEST,ATTACH}='+JSON.stringify({BASE:base,AUTH:token,TARGET:target,TEST:!!fixture||autoConnect,ATTACH:attach})+';\n'+(chat?'const CHAT=true;\n':'')+source('relay-worker.js'));
  }catch(error){server.close();throw error}
  return {
    connected:()=>Date.now()-online<15000,
    disconnect(){
      online=0;
      pending?.done(Object.assign(Error('浏览器连接中断'),{code:'disconnected'}));
    },
    close(){pending?.done(Error('关闭'));server.close();server.closeAllConnections();},
    async respond(request,signal){
      if(pending||!remaining||signal?.aborted||Date.now()-online>15000)throw Error('浏览器未连接、忙碌或达到请求上限');
      const job={id:randomUUID(),model:request.model,reasoning_effort:request.reasoning_effort,
        prompt:format(request),deadline:Date.now()+110000,...(chat?{plain:true}:{})};
      const text=await new Promise((resolve,reject)=>{
        const cancel=()=>done(Error('请求取消或超时'));
        const timer=setTimeout(()=>{record('relay_timeout',job);cancel()},110000);
        function done(err,value){
          const pendingSent=pending?.sent;
          clearTimeout(timer);signal?.removeEventListener('abort',cancel);pending=null;
          if(err){err.uncertain=!!pendingSent;reject(err);}else resolve(value);
        }
        pending={job,done};signal?.addEventListener('abort',cancel,{once:true});
      });
      return chat?{role:'assistant',content:text}:parseWebTurn(text,request.tools);
    }
  };
}
