import {createHash} from 'node:crypto';
import {nativeAgent} from './native-agent.mjs';

function text(message){
  const value=message?.content;
  if(typeof value==='string')return value;
  if(Array.isArray(value)&&value.every(p=>p.type==='text'&&typeof p.text==='string'))
    return value.map(p=>p.text).join('\n');
  return '';
}

export function question(message){
  if(message?.role!=='user')return '';
  const parts=text(message).split('<USER_REQUEST>');
  if(parts.length!==2)return '';
  const pair=parts[1].split('</USER_REQUEST>');
  return pair.length===2?pair[0].trim():'';
}

export function prompt({turns}){
  if(turns.length===1&&!/[\r\n]/.test(turns[0].content))return turns[0].content;
  return '请根据以下对话回答最后一条用户消息。'+JSON.stringify(turns);
}

const answer=content=>({role:'assistant',content});
const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
export function chat(agent,log=()=>{}){
  const native=nativeAgent(agent,log);
  const history=new Set(),submitted=new Set(),failures=new Set();
  let busy=false;
  return {close:()=>agent.close(),async reply(request,signal){
    const messages=request.messages||[];
    const current=question(messages.at(-1));
    if(native.accepts(messages,current)){
      if(busy)return answer('网页正在处理其他请求，本轮工具操作已暂停。');
      busy=true;
      try{return await native.reply(request,current,signal)}
      catch(e){log('native_error '+(e.uncertain?'uncertain':'stopped'));return answer('工具流程已停止，请检查原生工具记录，未自动重试。')}
      finally{busy=false}
    }
    if(!current){
      log('ignored '+messages.at(-1)?.role+' '+(text(messages.at(-1)).match(/<\/?[A-Z_]{3,30}>/g)||[]).filter(t=>/USER_REQUEST|ADDITIONAL_METADATA|CONTEXT/.test(t)).join(','));
      return answer('未识别到原生纯文本问题，未发送。');
    }
    if(current==='GB_STATUS')return answer(busy?'网页正在回答':agent.connected()?'Gemini 网页扩展已连接':'请重新加载 GravityBridge 扩展');
    if(current==='GB_WEB')return answer('固定测试已结束，请直接输入问题。');
    if(busy)return answer('上一条问题仍在处理，本条未发送。');
    if(!agent.connected())return answer('Gemini 网页扩展未连接，本条未发送。请检查 Chrome 扩展。');
    const turns=[{role:'user',content:current}];
    for(let i=messages.length-2;i>0&&turns.length<13;i-=2){
      const q=question(messages[i-1]),a=text(messages[i]).trim();
      if(messages[i].role!=='assistant'||!q||!a)break;
      if(failures.has(digest([q,a])))continue;
      if(!history.has(digest([q,a])))break;
      turns.unshift({role:'user',content:q},answer(a));
    }
    if(prompt({turns}).length>32000)return answer('本次对话超过 32000 字符，未发送。请缩短问题或开启新对话。');
    const id=digest([request.model,request.reasoning_effort,messages]);
    if(submitted.has(id))return answer('本轮已有提交记录，未重复发送。');
    busy=true;
    try{
      log('turns '+turns.length);
      const result=await agent.respond({model:request.model,reasoning_effort:request.reasoning_effort,turns},signal);
      submitted.add(id);
      history.add(digest([current,result.content.trim()]));
      if(history.size>500)history.delete(history.values().next().value);
      return result;
    }catch(e){
      if(e.uncertain){submitted.add(id);return answer('已许可网页发送，未能确认答案。请检查 Gemini 标签页，不会自动重发。')}
      const message='网页未发送。'+(e.code||'请检查扩展连接和网页模型。');
      failures.add(digest([current,message]));
      if(failures.size>100)failures.delete(failures.values().next().value);
      return answer(message);
    }finally{busy=false}
  }};
}
