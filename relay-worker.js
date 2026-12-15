// BASE, AUTH, TARGET, TEST and the isolated page script are prepared locally.
const rpc=async (op,body={})=>{
  const res=await fetch(BASE+'/'+op,{method:'POST',headers:{Authorization:'Bearer '+AUTH,
    'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',
    signal:AbortSignal.timeout(15000)});
  if(!res.ok) throw Error('offline');
  return res.json();
};
let running=false;
async function run(bound){
  if(running)return;
  running=true;
  await chrome.action.setBadgeText({text:'ON'});
  // Idle long-polling also needs the worker to stay awake between jobs.
  const heartbeat=setInterval(()=>chrome.runtime.getPlatformInfo(),20000);
  try{
    while(true){
      const job=await rpc('next');
      if(!job.id) continue;
      let tab,ownedWindow;
      let phase='create_tab';
      let preserveTab=ATTACH||job.plain;
      const progress=setInterval(()=>rpc('heartbeat',{id:job.id}).catch(()=>{}),7000);
      try{
        if(job.plain){
          // Hidden pages may not paint the final action bar. Require an explicit
          // per-turn terminator in that case, and strip it before returning.
          job.endMark='GBEND'+job.id.replaceAll('-','').slice(0,16);
          job.prompt='请回答以下请求。传输要求：在完整答案末尾另起一行原样追加 '+job.endMark+' ，此标记仅出现一次，不加标点或格式。用户请求：'+job.prompt;
          // Never create or focus a window. No normal window means no submission.
          const windows=await chrome.windows.getAll({windowTypes:['normal']});
          const normal=windows.filter(w=>!w.incognito&&w.type==='normal');
          const win=normal.filter(w=>w.state!=='minimized').sort((a,b)=>b.width-a.width)[0]||normal[0];
          if(!win)throw Error('no normal window');
          ownedWindow=win.id;
          tab=await chrome.tabs.create({windowId:ownedWindow,url:TARGET,active:false});
          if(tab.active||tab.windowId!==ownedWindow)throw Error('tab');
        }else tab=ATTACH?bound:await chrome.tabs.create({url:TARGET,active:TEST && TARGET.startsWith('https://gemini.google.com/')});
        const end=Math.min(job.deadline-15000,Date.now()+35000);
        phase='load_tab';
        let ready=false;
        while(Date.now()<end){
          const state=await chrome.tabs.get(tab.id);
          if(state.url&&new URL(state.url).origin===new URL(TARGET).origin){
            phase='controls_missing';
            const [probe]=await chrome.scripting.executeScript({
              target:{tabId:tab.id},injectImmediately:true,
              func:origin=>{
                if(location.origin!==origin)return 'wrong_origin';
                const visible=selector=>[...document.querySelectorAll(selector)].some(el=>el.getClientRects().length);
                if(visible('a[href*="accounts.google.com"][href*="SignIn"],a[href*="accounts.google.com/ServiceLogin"]'))return 'login_needed';
                if(!visible('[role="textbox"][contenteditable="true"]'))return 'editor_missing';
                return visible('button[aria-label^="打开模式选择器"],button[aria-label^="Open mode picker"]')?'ready':'picker_missing';
              },args:[new URL(TARGET).origin]
            });
            if(ATTACH&&probe?.documentId!==bound.documentId){phase='wrong_origin';throw Error(phase);}
            phase=probe?.result||'controls_missing';
            if(phase==='login_needed'){preserveTab=true;throw Error(phase);}
            if(phase==='ready'){ready=true;break;}
          }else if(state.status==='complete'){
            phase='outside_origin';
            // Never inspect or operate a sign-in or verification page.
            if(!TEST || TARGET.startsWith('https://gemini.google.com/')){
              preserveTab=true;
              if(state.url){
                const url=new URL(state.url);
                if(url.hostname==='accounts.google.com')phase='login_needed';
                else if(/(^|\.)google\.com$/.test(url.hostname)&&url.pathname.startsWith('/sorry/'))phase='verification_needed';
              }
              throw Error(phase);
            }
          }
          await new Promise(r=>setTimeout(r,600));
        }
        if(!ready)throw Error('tab not ready');
        phase='inject';
        const target=ATTACH?{tabId:tab.id,documentIds:[bound.documentId]}:{tabId:tab.id};
        await chrome.scripting.executeScript({target,files:['page.js']});
        phase='prepare';
        const preparing=chrome.scripting.executeScript({target,func:async job=>{
          try{return await globalThis.gravityTurn(job,()=>chrome.runtime.sendMessage({id:job.id}),
            ()=>chrome.runtime.sendMessage({id:job.id,submitted:true}),
            stage=>chrome.runtime.sendMessage({id:job.id,stage}).catch(()=>{}),
            job.plain?ms=>chrome.runtime.sendMessage({delay:ms}):undefined);}
          catch(e){return {error:e.message};}
        },args:[job]});
        let watchdog,result;
        try{
          [result]=await (job.plain?Promise.race([preparing,new Promise((_,reject)=>{
            watchdog=setTimeout(()=>reject(Error('prepare timeout')),30000);
          })]):preparing);
        }finally{clearTimeout(watchdog)}
        const reply=result.result;
        if(reply&&!reply.error){
          phase='capture';
          const stage=stage=>rpc('stage',{id:job.id,stage});
          await stage('observer_ready');
          while(Date.now()<job.deadline-5000){
            const [snapshot]=await chrome.scripting.executeScript({target,func:()=>{
              if(typeof globalThis.readGravityAnswer!=='function')return {changed:true};
              return {text:globalThis.readGravityAnswer()};
            }});
            if(snapshot.documentId!==result.documentId||snapshot.result?.changed){
              await stage('document_changed');break;
            }
            if(snapshot.result?.text){reply.text=snapshot.result.text;break;}
            await new Promise(done=>setTimeout(done,400));
          }
          if(!reply.text)await stage('capture_timeout');
        }
        const finished=await rpc('finish',{id:job.id,result:reply});
        if(job.plain&&finished.ok&&reply?.text){
          const current=await chrome.tabs.get(tab.id);
          const [safe]=await chrome.scripting.executeScript({target:{tabId:tab.id,documentIds:[result.documentId]},
            func:()=>![...document.querySelectorAll('[role="textbox"][contenteditable="true"]')].some(e=>e.innerText.trim())});
          if(!current.active&&current.windowId===ownedWindow&&safe?.result)preserveTab=false;
        }
      }catch(error){
        const reason=/cannot access|permission/i.test(error.message)?'tab_access':
          /no tab|closed|removed/i.test(error.message)?'tab_closed':phase;
        await rpc('finish',{id:job.id,result:{error:reason}});
      }
      finally{clearInterval(progress);if(tab&&!preserveTab)await chrome.tabs.remove(tab.id).catch(()=>{});}
      if(ATTACH)return;
    }
  }catch{}finally{clearInterval(heartbeat);running=false;await chrome.action.setBadgeText({text:'OFF'});
    if(typeof CHAT!=='undefined'&&CHAT)setTimeout(()=>run(),10000);
  }
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(sender.id!==chrome.runtime.id||sender.origin!==new URL(TARGET).origin)return;
  if([80,90,120].includes(msg.delay)){
    setTimeout(()=>reply(true),msg.delay);
    return true;
  }
  rpc(msg.stage?'stage':msg.submitted?'submitted':'commit',{id:msg.id,stage:msg.stage}).then(r=>reply(r.ok),()=>reply(false));
  return true;
});
async function bind(tab){
  if(running)return;
  try{
    const [check]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:(origin,local)=>{
      if(location.origin!==origin||!(local?location.pathname==='/':/^\/(?:u\/\d+\/)?app\/?$/.test(location.pathname)))return false;
      const visible=s=>[...document.querySelectorAll(s)].filter(e=>e.getClientRects().length);
      const boxes=visible('[role="textbox"][contenteditable="true"]');
      return boxes.length===1&&!boxes[0].innerText.trim()&&!visible('model-response,response-container,.model-response,user-query').length
        &&visible('button[aria-label^="打开模式选择器"],button[aria-label^="Open mode picker"]').length===1;
    },args:[new URL(TARGET).origin,TEST]});
    if(check?.result&&check.documentId)return run({id:tab.id,documentId:check.documentId});
  }catch{}
  await chrome.action.setBadgeText({text:'STOP'});
}
chrome.action.onClicked.addListener(ATTACH?bind:()=>run());
if(typeof CHAT!=='undefined'&&CHAT){
  chrome.runtime.onStartup.addListener(()=>run());
  run();
}else if(TEST&&ATTACH){
  // Local fixture only. A real Gemini tab is never selected automatically.
  chrome.tabs.onUpdated.addListener((id,change,tab)=>{
    if(change.status==='complete'&&tab.url===TARGET)bind(tab);
  });
  chrome.tabs.query({}).then(tabs=>{
    const tab=tabs.find(t=>t.url===TARGET&&t.status==='complete');
    if(tab)bind(tab);
  });
}else if(TEST){
  chrome.runtime.onStartup.addListener(run);
  chrome.runtime.onInstalled.addListener(run);
  run();
}
