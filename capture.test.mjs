import test from 'node:test';
import assert from 'node:assert/strict';
import {decideAnswer,plainAnswer} from './capture.mjs';
test('后台没有操作栏时，只接受稳定、唯一且位于结尾的本轮标记',()=>{
  const read=(candidate,ms=1900)=>plainAnswer({candidate,stop:true},ms,'GBENDtest');
  assert.equal(read('63\nGBENDtest'),'63');
  for(const s of ['63','63 GBENDother','GBENDtest','63 GBENDtest 继续','63 GBENDtest GBENDtest'])assert.equal(read(s),null);
  assert.equal(read('63 GBENDtest',900),null);
  assert.equal(plainAnswer({candidate:'63',actions:true},1500,'GBENDtest'),'63');
});
const answer='{"answer":"OK"}';
const tool='{"tool":"fixture_read","args":{"path":"sample"}}';
test('残留停止按钮只允许有操作栏且内容持续稳定的单个文本答案',()=>{
  const state={candidate:answer,actions:true,stop:true};
  assert.equal(decideAnswer(state,2499),null);
  assert.equal(decideAnswer(state,2500),answer);
  for(const change of [{actions:false},{busy:true},{ambiguous:true},{candidate:tool}]){
    assert.equal(decideAnswer({...state,...change},30000),null);
  }
});
test('拒绝半截 JSON、说明文字、混合工具及答案；清晰的单次调用可交给宿主校验',()=>{
  for(const candidate of ['','{"answer":"incomplete','thinking', '{"answer":" "}', '{"answer":"OK","tool":"read"}']){
    assert.equal(decideAnswer({candidate},5000),null);
  }
  assert.equal(decideAnswer({candidate:tool,ambiguous:true},5000),null);
  assert.equal(decideAnswer({candidate:tool},1500),tool);
  assert.equal(decideAnswer({candidate:answer},400),null);
  assert.equal(decideAnswer({candidate:answer},1500),answer);
});
