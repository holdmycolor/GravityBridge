// Rebuild the installed chat scripts without printing the local token.
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
const folder=new URL('./evidence/native-once/Chrome/',import.meta.url);
const worker=new URL('worker.js',folder);
const read=url=>readFileSync(url,'utf8');
const [header,mode]=read(worker).split('\n',2);
if(JSON.parse(read(new URL('manifest.json',folder))).version!=='0.4.0'||mode!=='const CHAT=true;')throw Error('需要已安装的对话版');
const cfg=JSON.parse(header.slice(header.indexOf('=')+1,-1));
if(cfg.ATTACH||cfg.TEST||cfg.TARGET!=='https://gemini.google.com/app'||!/^http:\/\/127\.0\.0\.1:\d+$/.test(cfg.BASE))throw Error('扩展配置不匹配');
const temp=new URL(randomUUID(),folder);
writeFileSync(temp,header+'\n'+mode+'\n'+read(new URL('./relay-worker.js',import.meta.url)),{flag:'wx',mode:0o600});
renameSync(temp,worker);
const code=['web-menu.mjs','select.mjs','capture.mjs','browser-turn.mjs'].map(file=>read(new URL(file,import.meta.url))
  .replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n');
writeFileSync(temp,'(()=>{'+code+'\n globalThis.gravityTurn=browserTurn;})();',{flag:'wx',mode:0o600});
renameSync(temp,new URL('page.js',folder));
