import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {managedBrowser} from './managed-browser.mjs';
import {nativeOnce} from './native-once.mjs';
import {tmpdir} from 'node:os';
import {mkdtempSync,readFileSync} from 'node:fs';

for(const code of ['login_needed','verification_needed','outside_origin']){
  test(code+' 保留验证窗口，拒绝自动重试',async()=>{
    let submits=0,kills=0;
    const agent={connected:()=>true,close(){},respond(){
      submits++;
      throw Object.assign(Error(code),{code});
    }};
    const browser=managedBrowser(agent,{chrome:'test',profile:'isolated',extension:'dummy',launch(){
      return Object.assign(new EventEmitter(),{kill(){kills++;}});
    }});
    await assert.rejects(browser.respond({}),{code});
    assert.equal(browser.status(),code);
    await assert.rejects(browser.respond({}));
    browser.close();
    assert.deepEqual([submits,kills],[1,0]);
  });
}
test('状态查询不启动浏览器、不占用单次机会，重复启动被锁阻止',async()=>{
  const home=mkdtempSync(tmpdir()+'/gb-standby-');
  const config={chrome:home+'/missing',profile:home+'/profile'};
  const trial=await nativeOnce(home,config);
  const query=content=>trial.reply({model:'gw-4-neon',reasoning_effort:'high',messages:[{role:'user',content}]});
  try{
    assert.match((await query('GB_STATUS')).content,/待机/);
    await assert.rejects(nativeOnce(home,config),{code:'EEXIST'});
    assert.equal(await query('hello'),null);
    assert.match((await query('GB_WEB')).content,/未通过|未连接/);
    assert.match((await query('GB_WEB')).content,/已结束/);
    const events=readFileSync(home+'/native-once/events.log','utf8');
    assert.equal(events.match(/browser_start/g)?.length,1);
    assert.doesNotMatch(events,/send_permitted/);
  }finally{trial.close();}
});
