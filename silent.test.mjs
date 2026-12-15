import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const worker=readFileSync(new URL('./relay-worker.js',import.meta.url),'utf8');
const target='https://gemini.google.com/app';
async function exercise(windows,active=false){
  const operations=[];
  const listener={addListener(){}};
  const tab={id:9,url:target,windowId:7,active:false};
  let calls=0,jobs=0;
  const chrome={
    action:{setBadgeText(){},onClicked:listener},
    runtime:{onMessage:listener,onStartup:listener},
    windows:{getAll:async()=>windows},
    tabs:{
      create:async opts=>{operations.push(['create',opts.windowId,opts.active,opts.url]);return tab},
      get:async()=>({...tab,active}),
      remove:async id=>operations.push(['remove',id])
    },
    scripting:{executeScript:async()=>[{documentId:'same',result:
      ['ready',null,{model:'gw-4-neon',level:'high'},{text:'62'},true][calls++]}]}
  };
  const fetch=async(url,opts)=>{
    if(url.endsWith('/next')&&jobs++)throw Error('test complete');
    if(url.endsWith('/finish'))operations.push(['finish',JSON.parse(opts.body).result.error||'ok']);
    return {ok:true,json:async()=>url.endsWith('/next')?{id:'1',plain:true,deadline:Date.now()+60000}:{ok:true}};
  };
  await runInNewContext(worker+'\nrun()',{chrome,fetch,URL,AbortSignal,setInterval,clearInterval,setTimeout,clearTimeout,
    BASE:'http://127.0.0.1',AUTH:'fixture',TARGET:target,TEST:false,ATTACH:false});
  return operations;
}
test('不创建窗口、不请求前台焦点，只清理自己的非活动标签页',async()=>{
  assert.doesNotMatch(worker,/windows\.(create|update)|tabs\.(update|highlight)|focused:\s*true/);
  const windows=[{id:7,type:'normal',focused:true}];
  const expected=[['create',7,false,target],['finish','ok']];
  assert.deepEqual(await exercise(windows),[...expected,['remove',9]]);
  assert.deepEqual(await exercise(windows,true),expected);
});
test('只有隐身窗口或没有普通窗口时不启动浏览器',async()=>{
  for(const list of [[],[{id:7,type:'normal',incognito:true}]])
    assert.deepEqual(await exercise(list),[['finish','create_tab']]);
});
