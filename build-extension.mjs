import {readFileSync,writeFileSync} from 'node:fs';
import {Script} from 'node:vm';
const path=name=>new URL(name,import.meta.url);
const files=['web-menu.mjs','select.mjs'].map(file=>readFileSync(path(file),'utf8')
  .replace(/^import .*$/gm,'').replace(/^export /gm,''));
const body=['(async()=>{',...files,
  "if(location.origin!=='https://gemini.google.com') throw Error('Unrecognized origin');",
  'const ui=geminiMenu();',
  'try { const menu=await ui.read(); return menu.selection; } finally { await ui.close(); }',
  '})()'].join('\n');
new Script(body);
writeFileSync(path('extension/menu-check.js'),body);
