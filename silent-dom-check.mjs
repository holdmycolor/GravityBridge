import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const dir=mkdtempSync(tmpdir()+'/gb-unpainted-');
const code=readFileSync(new URL('./capture.mjs',import.meta.url),'utf8').replace(/^export /gm,'');
const file=dir+'/check.html';
writeFileSync(file,`<!doctype html><body><script>
${code}
const tests=[
  ['<p>海风</p><p>83</p><button>复制</button><div>GBEND123</div>','海风\\n83'],
  ['<p>半句</p>',null],
  ['<p>旧答案 GBEND456</p>',null],
  ['<model-thoughts>思考 GBEND123</model-thoughts>',null],
  ['<p>前半句 GBEND123 后半句</p>',null],
  ['<p>正文</p><span aria-hidden="true">GBEND123</span>',null]
];
const results=tests.map(([html,expected])=>{
  const host=document.createElement('section');
  host.innerHTML='<model-response style="display:none"><message-content>'+html+'</message-content></model-response>';
  document.body.append(host);
  const watcher=watchAnswer(host.ownerDocument,()=>{},true,'GBEND123');
  const premature=watcher.sample();
  host.remove();
  return {watcher,expected,premature,host};
});
setTimeout(()=>{
  let passed=0;
  for(const {watcher,expected,premature,host} of results){
    document.body.append(host);
    if(premature===null&&watcher.sample()===expected)passed++;
    watcher.stop();host.remove();
  }
  document.body.textContent='PASSED '+passed;
},2100);
</script>`);
const output=execFileSync(process.argv[2]||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new','--disable-background-networking','--no-first-run','--disable-sync',
   '--user-data-dir='+dir+'/profile','--virtual-time-budget=3000','--dump-dom',pathToFileURL(file).href],
  {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','ignore']});
assert.match(output,/<body>PASSED 6<\/body>/);
console.log('PASS 6 unpainted DOM cases');
