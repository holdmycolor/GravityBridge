// Replay only a previously failed GB_WEB test on the dedicated Mac fixture.
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
const home=realpathSync(process.argv[2]);
assert.ok(home.startsWith(realpathSync(tmpdir())+'/gb-verify-'));
const run=home+'/native-once';
const prior=home+'/native-initial';
assert.ok(existsSync(prior+'/events.log')&&!existsSync(prior+'/committed'));
assert.ok(!existsSync(run+'/committed'));
const transcript=realpathSync(process.argv[3]);
assert.ok(transcript.startsWith(home+'/.gemini/antigravity/brain/')&&transcript.endsWith('/transcript_full.jsonl'));
const [first,second]=readFileSync(transcript,'utf8').split('\n');
assert.ok(first.includes('GB_WEB')&&second.includes('扩展未连接')&&second.includes('custom-gw-4-neon-high'));
const port=Number(process.argv[4]);
const owner=execFileSync('/usr/sbin/lsof',['-nP','-t','-iTCP:'+port,'-sTCP:LISTEN'],{encoding:'utf8'}).trim();
assert.match(owner,/^\d+$/);
assert.equal(execFileSync('ps',['-p',owner,'-o','comm='],{encoding:'utf8'}).trim(),home+'/GravityBridge Test.app/Contents/MacOS/Antigravity');
assert.ok(readFileSync(run+'/events.log','utf8').trim().endsWith(' connected'));
writeFileSync(run+'/replay.lock',new Date().toISOString(),{flag:'wx',mode:0o600});
const response=await fetch('http://127.0.0.1:'+port+'/v1internal:streamGenerateContent?alt=sse',{
  method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',
  body:JSON.stringify({model:'custom-gw-4-neon-high',request:{contents:[{role:'user',parts:[{text:'GB_WEB'}]}]}}),
  signal:AbortSignal.timeout(115000)
});
const body=await response.text();
assert.equal(response.status,200);
assert.ok(/"text"\s*:\s*"GB_NATIVE_WEB_OK"/.test(body),'回包不匹配，请核对事件日志，禁止自动重发');
assert.ok(existsSync(run+'/committed'));
assert.ok(readFileSync(run+'/events.log','utf8').includes(' verified'));
writeFileSync(run+'/proxy-verified',new Date().toISOString(),{flag:'wx',mode:0o600});
console.log('PASS desktop proxy → browser → real Gemini → desktop SSE: GB_NATIVE_WEB_OK');
