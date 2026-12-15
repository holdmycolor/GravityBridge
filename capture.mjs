// Executed in the isolated world of a fresh, extension-owned conversation.
export function decideAnswer(sample,stableMs) {
  const {candidate,stop,busy,actions,ambiguous}=sample;
  if(!candidate||busy)return null;
  let data;
  try {data=JSON.parse(candidate);}catch{return null;}
  if(!data||typeof data!=='object'||Array.isArray(data))return null;
  const keys=Object.keys(data).sort().join(',');
  const answer=keys==='answer'&&typeof data.answer==='string'&&data.answer.trim();
  const tool=keys==='args,tool'&&typeof data.tool==='string'&&data.args&&
    typeof data.args==='object'&&!Array.isArray(data.args);
  if(!answer&&!tool)return null;
  if(tool&&(ambiguous||stop))return null;
  if(stop&&(!actions||!answer||ambiguous))return null;
  if(stableMs<(stop?2500:actions?550:1250))return null;
  return candidate;
}

export function plainAnswer({candidate,actions,stop,busy},stableMs,endMark){
  if(!candidate||stableMs<1200)return null;
  const at=endMark?candidate.indexOf(endMark):-1;
  if(at!==-1){
    if(at===0||at+endMark.length!==candidate.length||stableMs<1800)return null;
    return candidate.slice(0,at).trim()||null;
  }
  return actions&&!stop&&!busy?candidate:null;
}

export function watchAnswer(doc,report,plain=false,endMark) {
  const ignore='model-thoughts,thought-chip,.thoughts-content,[data-test-id="thoughts-content"],user-query,[aria-hidden="true"],[hidden],message-actions,button';
  const visible=e=>e.getClientRects().length>0&&!e.closest('[hidden],[aria-hidden="true"]')&&getComputedStyle(e).visibility!=='hidden';
  const usable=e=>visible(e)&&!e.closest(ignore);
  const roots='model-response,response-container,.model-response';
  const seen=new Set();
  function note(stage){if(!seen.has(stage)){seen.add(stage);report(stage);}}
  // Unpainted tabs may have text nodes before innerText or layout is available.
  // Only trust this path when the current turn's unique terminator is present.
  function unpainted(){
    if(!plain||!endMark)return '';
    const root=[...doc.querySelectorAll(roots)].filter(e=>!e.closest(ignore))
      .map(el=>el.closest('model-response')||el).at(-1);
    if(!root)return '';
    for(const selector of ['message-content','.model-response-text,.response-content','.markdown','pre code']){
      const blocks=[...root.querySelectorAll(selector)].filter(b=>!b.closest(ignore));
      if(!blocks.length)continue;
      const candidate=blocks.map(b=>{
        const clean=b.cloneNode(true);
        clean.querySelectorAll(ignore+',.code-block-decoration,.language-label,mat-icon,script,style,template,noscript').forEach(n=>n.remove());
        clean.querySelectorAll('br').forEach(n=>n.replaceWith('\n'));
        clean.querySelectorAll('p,li,pre,div,tr').forEach(n=>n.append('\n'));
        return clean.textContent.trim();
      }).filter(Boolean).join('\n\n');
      return plainAnswer({candidate},1800,endMark)?candidate:'';
    }
    return '';
  }
  function read(){
    const root=[...doc.querySelectorAll(roots)].filter(usable).map(el=>el.closest('model-response')||el).at(-1);
    if(!root)return {};
    note('answer_root');
    const stop=[...doc.querySelectorAll('button[aria-label],button.stop-button')].some(b=>
      visible(b)&&(/停止回答|停止生成|stop (?:response|generating)/i.test(b.ariaLabel||'')||b.matches('.stop-button')));
    const actions=[...root.querySelectorAll('message-actions,[data-test-id="response-actions"],.response-actions')].some(visible);
    const busy=[...root.querySelectorAll('[aria-busy="true"],pending-response')].some(visible);
    if(stop||busy)note('generating');
    if(actions)note('actions_visible');
    let blocks=[];
    for(const sel of ['message-content','.model-response-text,.response-content','.markdown','pre code']){
      blocks=[...root.querySelectorAll(sel)].filter(usable);
      if(blocks.length)break;
    }
    if(!blocks.length)return {stop,busy,actions};
    note('answer_visible');
    if(blocks.length>1)note('multiple_blocks');
    if(plain){
      const candidate=blocks.map(b=>b.innerText.trim()).filter(Boolean).join('\n\n');
      if(candidate)note('answer_candidate');
      return {stop,busy,actions,candidate};
    }
    const block=blocks.at(-1);
    const clean=block.cloneNode(true);
    clean.querySelectorAll(ignore+',.code-block-decoration,.language-label,mat-icon,script,style').forEach(n=>n.remove());
    const raw=clean.textContent.trim();
    const candidate=raw.replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i,'$1').trim();
    if(candidate)note('answer_candidate');
    return {stop,busy,actions,candidate,ambiguous:blocks.length!==1};
  }
  let lastKey,changed=0,dirty=true;
  const observer=new MutationObserver(()=>{dirty=true;});
  observer.observe(doc.body,{childList:true,subtree:true,characterData:true,attributes:true,
    attributeFilter:['aria-busy','aria-label','hidden','aria-hidden','class']});
  let sample={},lastRead=0;
  return {
    sample(){
      const now=performance.now();
      if(dirty||now-lastRead>900){
        dirty=false;lastRead=now;sample=read();
        if(plain&&endMark&&!sample.candidate?.includes(endMark)){
          const fallback=unpainted();
          if(fallback){
            note('answer_candidate');
            sample={...sample,candidate:fallback};
          }
        }
        const key=JSON.stringify(sample);
        if(lastKey!==key){changed=now;lastKey=key;}
      }
      const text=plain?plainAnswer(sample,now-changed,endMark):decideAnswer(sample,now-changed);
      if(text){note(sample.stop?'settled_with_actions':'settled');observer.disconnect();}
      return text;
    },
    stop(){observer.disconnect();}
  };
}
