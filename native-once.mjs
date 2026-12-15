import {managedBrowser} from './managed-browser.mjs';
import {appendFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import {relay} from './relay.mjs';
export function isTestTurn(request,command='GB_WEB'){
  if(request.model!=='gw-4-neon'||request.reasoning_effort!=='high')return false;
  const last=request.messages?.at(-1);
  if(last?.role!=='user')return false;
  const text=Array.isArray(last.content)?last.content.filter(p=>p.type==='text').map(p=>p.text).join('\n'):last.content;
  return typeof text==='string' && (command==='GB_STATUS'
    ? /(?:^|\n|<USER_REQUEST>)\s*GB_STATUS\s*(?:$|\n|<\/USER_REQUEST>)/
    : /(?:^|\n|<USER_REQUEST>)\s*GB_WEB\s*(?:$|\n|<\/USER_REQUEST>)/).test(text);
}
export async function nativeOnce(home,settings,fixture=null){
  const run=home+'/native-once';
  let resume=false;
  const pristine=()=>readdirSync(run).join(',')==='Chrome';
  try{mkdirSync(run,{mode:0o700})}catch(error){
    if(error.code!=='EEXIST'||!settings.resume||settings.attach!==true||fixture||!pristine())throw error;
    resume=true;
  }
  // Each test relay has a unique port and authorization token.
  const attach=settings.attach===true;
  const extension=attach?run+'/Chrome':run+'/extension-'+Date.now();
  let timeout,used=false,expired=false;
  const arm=()=>{timeout??=setTimeout(()=>{expired=true;record('expired');close()},1800000);};
  const record=event=>{
    if(event==='bound')arm();
    if(event==='send_permitted')writeFileSync(run+'/committed','1',{flag:'wx',mode:0o600});
    appendFileSync(run+'/events.log',new Date().toISOString()+' '+event+'\n',{mode:0o600});
  };
  const expected=fixture?'GB_LOCAL_ONLY':'GB_NATIVE_WEB_OK';
  const agent=await relay(extension,fixture,1,record,()=> '仅返回 JSON {"answer":"'+expected+'"}',!attach,attach,resume);
  if(resume&&!pristine()){agent.close();throw Error('已有测试记录，停止恢复')}
  const browser=attach?{
    status:()=>used?'closed':agent.connected()?'connected':'waiting',
    respond:agent.respond,close:agent.close
  }:managedBrowser(agent,{chrome:settings.chrome,profile:settings.profile,extension,record});
  const warmup=!attach&&settings.prewarm===true?browser.warm().catch(()=>record('warm_failed')):null;
  const close=()=>browser.close();
  if(!attach)arm();
  return {close(){clearTimeout(timeout);close()},async reply(request,signal){
    const answer=content=>({role:'assistant',content});
    if(isTestTurn(request,'GB_STATUS')){
      const labels={waiting:'请在 Chrome 的空白 Gemini 页面点击 GravityBridge 扩展',idle:'待机，按需启动',connecting:'正在连接扩展',connected:'扩展已连接，登录状态待网页确认',
        busy:'正在处理',closed:'测试已结束',disconnected:'扩展已断开',stopping:'正在释放测试浏览器',
        login_needed:'请在测试浏览器登录',verification_needed:'请在测试浏览器完成 Google 验证',
        outside_origin:'请检查测试浏览器中的跳转',wrong_origin:'页面已跳转，请检查',uncertain:'发送结果不确定，禁止自动重发'};
      return answer(expired?'本次 30 分钟测试窗口已到期。':labels[browser.status()]);
    }
    if(!isTestTurn(request))return null;
    if(expired)return answer('测试已到期，未发送。');
    if(used)return answer('本次网页测试已结束，不再发送。');
    if(attach&&!agent.connected())return answer('尚未绑定空白 Gemini 页面，未发送。请点击 GravityBridge 扩展并用 GB_STATUS 确认。');
    if(warmup&&browser.status()==='connecting')return answer('扩展正在连接，未发送。');
    used=true;
    record('native_trigger');
    try{
      const result=await browser.respond({model:'gw-4-neon',reasoning_effort:'high'},signal);
      if(result.content!==expected)throw Error();
      record(fixture?'fixture_verified':'verified');
      return result;
    }catch(e){
      record('failed');
      if(expired&&!e.uncertain)return answer('测试已到期，未发送。');
      if(e.message==='扩展未连接')return answer('扩展未连接，未发送。本次测试已停止。');
      if(e.uncertain)return answer('发送许可已发出，结果不确定。请检查网页记录，不会自动重发。');
      if(e.code==='login_needed')return answer('未发送，请在测试浏览器登录 Google。本次测试已停止。');
      if(e.code==='verification_needed')return answer('未发送，请在测试浏览器完成 Google 验证。本次测试已停止。');
      if(['outside_origin','wrong_origin'].includes(e.code))return answer('页面已跳转，未发送。请检查测试浏览器中的登录或验证提示。');
      return answer('网页测试未通过，请检查本机测试记录。');
    }finally{clearTimeout(timeout);close();}
  }};
}
