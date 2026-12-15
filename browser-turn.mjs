// Runs in an isolated world. An attached tab must be blank before any change.
import {geminiMenu,selectVerified} from './select.mjs';
import {watchAnswer} from './capture.mjs';

export async function browserTurn(job,authorize,submitted,report=()=>{},delay=ms=>new Promise(r=>setTimeout(r,ms))) {
  const shown=sel=>[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length);
  const english={'开启临时对话':'Turn on temporary chat','关闭临时对话':'Turn off temporary chat','发送':'Send message'};
  const button=name=>shown('button[aria-label]').find(e=>[name,english[name]].includes(e.ariaLabel)&&!e.disabled);
  async function wait(read,limit=7000) {
    const until=Math.min(Date.now()+limit,job.deadline-5000);
    while(Date.now()<until) {
      const result=read();
      if(result) return result;
      await delay(90);
    }
    throw Error('网页等待超时');
  }
  const answers=()=>shown('model-response, response-container, .model-response, user-query');
  const temp=await wait(()=>button('开启临时对话')||button('关闭临时对话'));
  const editors=shown('[role="textbox"][contenteditable="true"]');
  if(answers().length||editors.length!==1||editors[0].innerText.trim())throw Error('非空会话');
  if(temp===button('开启临时对话')) temp.click();
  await wait(()=>button('关闭临时对话'));
  const box=await wait(()=>shown('[role="textbox"][contenteditable="true"]')[0]);
  if(answers().length||box.innerText.trim()) throw Error('非空会话');
  await selectVerified(geminiMenu(document,delay),job);
  box.focus();
  if(!document.execCommand('insertText',false,job.prompt)) throw Error('写入失败');
  const send=await wait(()=>button('发送'));
  const normalize=s=>s.replace(/\r\n/g,'\n').trim();
  const verified=await selectVerified(geminiMenu(document,delay),job);
  if(!button('关闭临时对话')||button('发送')!==send||answers().length||
      normalize(box.innerText)!==normalize(job.prompt)||Date.now()>=job.deadline)
    throw Error('发送条件已改变');
  if(!await authorize()) throw Error('已取消');
  if(!send.isConnected||send.disabled||!button('关闭临时对话')||
     normalize(box.innerText)!==normalize(job.prompt))throw Error('发送条件已改变');
  const watcher=watchAnswer(document,report,job.plain,job.endMark);
  globalThis.readGravityAnswer=()=>watcher.sample();
  send.click();
  await submitted();
  return verified;
}
