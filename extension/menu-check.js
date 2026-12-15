(async()=>{
// Read only the open Gemini model and effort menus. No account or chat data.
function inspectMenu(root=document) {
  const rows=[...root.querySelectorAll('[role="menuitemradio"]')]
    .filter(e=>e.getClientRects().length)
    .map(e=>({
      text:(e.innerText??e.textContent).trim().replace(/\s+/g,' '),
      locked:e.matches(':disabled,[aria-disabled="true"]') ||
        !!e.querySelector('mat-icon[data-mat-icon-name="lock"]'),
      checked:e.getAttribute('aria-checked')==='true'
    }));
  return parseMenu(rows);
}

function effortLabel(text){
  const name=text.trim().match(/^(低|中|高|Low|Medium|High)(?:\s|$)/)?.[1];
  return ({低:'low',中:'medium',高:'high',Low:'low',Medium:'medium',High:'high'})[name];
}
function parseMenu(rows) {
  const models=[], levels=[];
  for(const {text,checked,locked} of rows) {
    const level=effortLabel(text);
    if(level) {
      levels.push({level,checked,locked});
      continue;
    }
    const match=text.match(/(?:^|\s)(4 (?:Hydrogen|Neon|Carbon))$/);
    const name=match?.[1] ?? (/^(?:自动|Auto)(?:\s|$)/.test(text)?'Auto':null);
    if(!name) throw Error('无法辨认网页菜单项');
    models.push({id:name.toLowerCase().replace(' ','-'),name,checked,locked});
  }
  const selected=models.filter(m=>m.checked);
  if(selected.length!==1 || selected[0].locked || new Set(models.map(m=>m.id)).size!==models.length)
    throw Error('无法确认当前网页模型');
  const current=selected[0], active=levels.filter(l=>l.checked);
  if(current.id==='auto') return {models,available:[],selection:{model:'auto',level:null}};
  if(active.length!==1 || active[0].locked || new Set(levels.map(l=>l.level)).size!==levels.length)
    throw Error('请打开并核对思考等级');
  return {models,selection:{model:'gw-'+current.id,level:active[0].level},
    available:[{id:current.id,name:current.name,levels:levels.filter(l=>!l.locked).map(l=>l.level)}]};
}

function verifySelection(menu, request) {
  const {model,level}=menu.selection;
  if(model==='auto'||model!==request.model||level!==request.reasoning_effort)
    throw Error('网页模型或强度与主对话不一致，已阻止发送');
  return true;
}



async function selectVerified(ui,request) {
  const choice=await ui.models();
  const target=choice.find(m=>m.model===request.model);
  if(!target||target.locked||choice.filter(m=>m.model===request.model).length!==1)
    throw Error('模型不可用');
  if(!target.checked) await ui.pick(target);
  let menu=await ui.read();
  if(menu.selection.model!==request.model) throw Error('模型切换未生效');
  if(!menu.available[0]?.levels.includes(request.reasoning_effort)) throw Error('思考等级不可用');
  if(menu.selection.level!==request.reasoning_effort){
    await ui.effort(request.reasoning_effort);
    menu=await ui.read();
  }
  verifySelection(menu,request);
  await ui.close();
  return menu.selection;
}

function geminiMenu(doc=document) {
  const visible=selector=>[...doc.querySelectorAll(selector)].filter(el=>el.getClientRects().length);
  const radios=()=>visible('[role="menuitemradio"]');
  const picker=()=>visible('button[aria-label^="打开模式选择器"],button[aria-label^="Open mode picker"]')[0];
  async function wait(check) {
    for(let i=0;i<60;i++){
      const value=check();
      if(value) return value;
      await new Promise(done=>setTimeout(done,80));
    }
    throw Error('网页菜单未就绪');
  }
  async function open(){
    const control=await wait(picker);
    if(control.getAttribute('aria-expanded')!=='true') control.click();
    await wait(()=>radios().length);
  }
  async function pick({el}){
    if(!el?.isConnected||el.matches(':disabled,[aria-disabled="true"]')||
      el.querySelector('mat-icon[data-mat-icon-name="lock"]')) throw Error('网页选项不可用');
    el.click();
    await wait(()=>!radios().length);
  }
  return {
    async models(){
      await open();
      return radios().flatMap(el=>{
        const name=el.innerText.trim().match(/4 (Neon|Hydrogen|Carbon)$/)?.[1];
        return name?[{model:'gw-4-'+name.toLowerCase(),el,
          checked:el.getAttribute('aria-checked')==='true',
          locked:el.matches(':disabled,[aria-disabled="true"]')||!!el.querySelector('mat-icon[data-mat-icon-name="lock"]')}]:[];
      });
    },
    pick,
    async read(){
      await open();
      const entry=await wait(()=>visible('[role="menuitem"]').find(e=>['思考等级','Thinking level'].includes(e.innerText.trim())));
      if(entry.getAttribute('aria-expanded')!=='true') entry.click();
      await wait(()=>radios().some(e=>effortLabel(e.innerText)));
      return inspectMenu(doc);
    },
    effort(level){return pick({el:radios().find(e=>effortLabel(e.innerText)===level)})},
    async close(){
      for(let i=0;i<2&&radios().length;i++){
        doc.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',keyCode:27,bubbles:true}));
        await new Promise(done=>setTimeout(done,120));
      }
      await wait(()=>!radios().length);
    }
  };
}

if(location.origin!=='https://gemini.google.com') throw Error('Unrecognized origin');
const ui=geminiMenu();
try { const menu=await ui.read(); return menu.selection; } finally { await ui.close(); }
})()