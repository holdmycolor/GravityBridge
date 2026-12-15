import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {readFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {relay} from './relay.mjs';
import assert from 'node:assert/strict';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function browserCheck(executable){
  const dir=mkdtempSync(tmpdir()+'/gb-chrome-');
  const sent=[];
  let stuck=false;
  const page=readFileSync(new URL('fixture.html',import.meta.url),'utf8');
  let login=false;
  const fixture=createServer(async(req,res)=>{
    if(req.url==='/sent'){
      let label='';for await(const data of req)label+=data;
      sent.push(label);res.end();return;
    }
    res.setHeader('Content-Type','text/html;charset=utf-8');
    if(login)return res.end('<a href="https://accounts.google.com/ServiceLogin">登录</a>');
    res.end(stuck?page.replace('if(!location.search)','if(false)'):page);
  });
  fixture.listen(0,'127.0.0.1');await once(fixture,'listening');
  const extension=dir+'/extension';
  const events=[];
  const agent=await relay(extension,'http://127.0.0.1:'+fixture.address().port+'/',16,event=>events.push(event));
  const child=spawn(executable,['--headless=new','--no-first-run','--disable-background-networking','--disable-sync',
    '--user-data-dir='+dir+'/profile','--disable-extensions-except='+extension,'--load-extension='+extension,'about:blank'],{stdio:'ignore'});
  const close=()=>{child.kill();fixture.close();fixture.closeAllConnections();agent.close()};
  child.on('error',close);
  try{
    for(let i=0;i<100&&!agent.connected();i++)await sleep(100);
    assert.ok(agent.connected(),'扩展未连接');
    if(process.env.GB_IDLE_CHECK==='1'){
      await sleep(60000);
      assert.ok(agent.connected(),'空闲一分钟后扩展已掉线');
      console.log('PASS idle 60s');
    }
    const request={model:'gw-4-hydrogen',reasoning_effort:'medium',messages:[{role:'user',content:'local'}]};
    if(process.env.GB_LOGIN_CHECK==='1'){
      login=true;
      await assert.rejects(agent.respond(request),{code:'login_needed',uncertain:false});
      assert.equal(sent.length,0);
      login=false;
      console.log('PASS login required, zero sends');
    }
    await assert.rejects(agent.respond({...request,model:'gw-4-carbon'}));
    stuck=true;
    await assert.rejects(agent.respond(request));
    stuck=false;
    const ctrl=new AbortController();
    const cancelled=agent.respond(request,ctrl.signal);ctrl.abort();
    await assert.rejects(cancelled);
    assert.equal(sent.length,0);
    const answer=await agent.respond(request);
    assert.equal(answer.content,'[GravityBridge 本地模拟] gw-4-hydrogen / medium');
    assert.deepEqual(sent,['gw-4-hydrogen / medium']);
    if(process.env.GB_CAPTURE_CHECK==='1'){
      for(const name of ['stale-stop','alternate','partial','thinking-only']){
        const signal=AbortSignal.timeout(15500);
        const start=events.length;
        const result=await agent.respond({...request,messages:[{role:'user',content:name}]},signal).catch(()=>null);
        console.log(name,events.slice(start).join(','));
        if(name==='thinking-only')assert.ok(!result && signal.aborted);
        else assert.equal(result?.content,answer.content);
      }
      assert.equal(sent.length,5);
      console.log('PASS capture regression');
      return {respond:agent.respond,close,sent};
    }
    assert.ok(events.includes('multiple_blocks')&&events.includes('answer_candidate'));
    assert.deepEqual(events.filter(e=>['send_permitted','send_clicked','response_received'].includes(e)),
      ['send_permitted','send_clicked','response_received']);
    console.log('PASS extension → local page, locked/stuck/cancel, one successful send');
    return {respond:agent.respond,close,sent};
  }catch(err){close();throw err;}
}
