import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import {relay} from './relay.mjs';
import {managedBrowser} from './managed-browser.mjs';

const chrome=process.env.GB_TEST_CHROME;
assert.ok(chrome,'请设置 GB_TEST_CHROME');
const root=mkdtempSync(tmpdir()+'/gb-connection-');
const extension=root+'/extension';
const page=readFileSync(new URL('./fixture.html',import.meta.url),'utf8');
let sent=0,proc,starts=0;
const site=createServer((req,res)=>{
  if(req.url==='/sent'){
    sent++;
    if(sent===3)proc.kill('SIGTERM');
    res.end();return;
  }
  res.setHeader('Content-Type','text/html;charset=utf-8');
  res.end(page);
});
site.listen(0,'127.0.0.1');
await once(site,'listening');
const agent=await relay(extension,'http://127.0.0.1:'+site.address().port+'/',4);
const browser=managedBrowser(agent,{chrome,extension,profile:root+'/profile',headless:true,idleMs:500,
  launch(...args){starts++;return proc=spawn(...args);}});
const request={model:'gw-4-hydrogen',reasoning_effort:'medium',messages:[{role:'user',content:'local'}]};
try{
  assert.equal(starts,0);
  const first=browser.respond(request);
  await assert.rejects(browser.respond(request));
  assert.equal((await first).content,'[GravityBridge 本地模拟] gw-4-hydrogen / medium');
  for(let n=0;n<100&&browser.status()!=='idle';n++)await wait(100);
  assert.equal(browser.status(),'idle');
  assert.equal((await browser.respond(request)).content,'[GravityBridge 本地模拟] gw-4-hydrogen / medium');
  assert.equal(starts,2);
  const exited=once(proc,'exit');
  proc.kill('SIGTERM');
  await exited;
  assert.equal(agent.connected(),false);
  await assert.rejects(browser.respond(request),{uncertain:true});
  assert.equal(browser.status(),'uncertain');
  await assert.rejects(browser.respond(request));
  assert.deepEqual([starts,sent],[3,3]);
  console.log('PASS lazy startup, busy rejection, idle wake, crash recovery, no retry after commit');
}finally{
  browser.close();site.close();site.closeAllConnections();
}
