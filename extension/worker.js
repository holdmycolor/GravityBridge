chrome.action.onClicked.addListener(async tab=>{
  const tabId=tab.id;
  try {
    if(new URL(tab.url).origin!=='https://gemini.google.com') throw Error('请打开 Gemini 网页版');
    const [{result}]=await chrome.scripting.executeScript({target:{tabId},files:['menu-check.js']});
    if(!result?.model) throw Error('当前模型或强度无法确认');
    await chrome.action.setBadgeText({tabId,text:result.level.toUpperCase().slice(0,3)});
    await chrome.action.setTitle({tabId,title:result.model+' · '+result.level});
  } catch {
    await chrome.action.setBadgeText({tabId,text:'?'});
    await chrome.action.setTitle({tabId,title:'无法确认，请检查 Gemini 网页及模型菜单'});
  }
});
