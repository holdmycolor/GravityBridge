// Read only the open Gemini model and effort menus. No account or chat data.
export function inspectMenu(root=document) {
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

export function effortLabel(text){
  const name=text.trim().match(/^(低|中|高|Low|Medium|High)(?:\s|$)/)?.[1];
  return ({低:'low',中:'medium',高:'high',Low:'low',Medium:'medium',High:'high'})[name];
}
export function parseMenu(rows) {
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

export function verifySelection(menu, request) {
  const {model,level}=menu.selection;
  if(model==='auto'||model!==request.model||level!==request.reasoning_effort)
    throw Error('网页模型或强度与主对话不一致，已阻止发送');
  return true;
}
