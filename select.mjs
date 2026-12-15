import {inspectMenu,verifySelection,effortLabel} from './web-menu.mjs';

export async function selectVerified(ui,request) {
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

export function geminiMenu(doc=document,delay=ms=>new Promise(done=>setTimeout(done,ms))) {
  const visible=selector=>[...doc.querySelectorAll(selector)].filter(el=>el.getClientRects().length);
  const radios=()=>visible('[role="menuitemradio"]');
  const picker=()=>visible('button[aria-label^="打开模式选择器"],button[aria-label^="Open mode picker"]')[0];
  async function wait(check) {
    for(let i=0;i<60;i++){
      const value=check();
      if(value) return value;
      await delay(80);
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
        await delay(120);
      }
      await wait(()=>!radios().length);
    }
  };
}
