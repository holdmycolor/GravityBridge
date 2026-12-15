import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMenu,verifySelection} from './web-menu.mjs';
import {catalog} from './bridge.mjs';

// Visible menu labels and states observed on 2026-12-14. No chat content.
const rows=['自动 根据需求调整回答','日常帮助 4 Hydrogen','更深入的分析 4 Neon',
  '代码和复杂工作 4 Carbon','低 快速、高效','中 深度适中','高 超级详尽']
  .map((text,i)=>({text,checked:i===2||i===4,locked:i===3}));

test('英文菜单以实际选中项为准，Low 不能冒充 High',()=>{
  const english=['Auto\nAdapts to your needs','Everyday help\n4 Hydrogen','Deeper analysis\n4 Neon',
    'Code and complex work\n4 Carbon','Low\nFast and efficient','Medium\nBalanced depth','High\nExtra thorough']
    .map((text,i)=>({...rows[i],text}));
  const menu=parseMenu(english);
  assert.deepEqual(menu.selection,{model:'gw-4-neon',level:'low'});
  assert.throws(()=>verifySelection(menu,{model:'gw-4-neon',reasoning_effort:'high'}));
  assert.deepEqual(menu.available[0].levels,['low','medium','high']);
});
test('仅为已展开强度的模型生成原生菜单配置',()=>{
  const menu=parseMenu(rows);
  assert.deepEqual(menu.models.filter(m=>m.locked).map(m=>m.name),['4 Carbon']);
  const {models}=catalog(menu.available,12345);
  assert.deepEqual(models.map(m=>m.externalModelName+'/'+m.reasoningEffort),
    ['gw-4-neon/low','gw-4-neon/medium','gw-4-neon/high']);
  assert.ok(verifySelection(menu,{model:'gw-4-neon',reasoning_effort:'low'}));
  for(const [model,reasoning_effort] of [['gw-4-neon','high'],['gw-4-carbon','low'],['gw-4-hydrogen','low']])
    assert.throws(()=>verifySelection(menu,{model,reasoning_effort}));
});
test('未展开、锁定、重复、未知或自动模式均不能替代手选档位',()=>{
  assert.throws(()=>parseMenu(rows.slice(0,4)));
  assert.throws(()=>parseMenu([...rows,rows[5]]));
  assert.throws(()=>parseMenu([...rows,{text:'未知'}]));
  assert.throws(()=>parseMenu(rows.map((r,i)=>i===2?{...r,locked:true}:r)));
  const auto=parseMenu(rows.slice(0,4).map((r,i)=>({...r,checked:i===0})));
  assert.deepEqual(auto.available,[]);
  assert.throws(()=>verifySelection(auto,{model:'gw-4-neon',reasoning_effort:'low'}));
});
