'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {assess}=require('../suites/skill-eval/evidence.cjs');
const command='node cli.cjs --stdout p3 measure partial.json';
const result={ok:true,command:'p3',exitCode:0,usage:{complete:false},tokensPerDelivery:null,missingSessions:['s3']};
function check(data=result,cmd=command,options={}){
  return assess({id:'partial',answer:'s3 null',auto:true,fileChanges:0,...options},[
    {command:cmd,exit_code:0,aggregated_output:JSON.stringify(data)}
  ]);
}
test('text alone or JSON from unrelated commands cannot pass',()=>{
  assert.equal(check().pass,true);
  assert.equal(check(result,'Get-Content cli.cjs').pass,false);
  assert.equal(check(result,'node cli.cjs --stdout prompts x').pass,false);
  assert.equal(check({ok:true}).pass,false);
  assert.equal(check({...result,exitCode:2}).pass,false);
  assert.equal(check({...result,usage:{complete:true}}).pass,false);
  assert.equal(check(result,command,{fileChanges:1}).pass,false);
  assert.equal(check(result,command,{auto:false}).pass,false);
});
test('valid negative result with a recovered path failure',()=>{
  const r=assess({id:'empty',auto:true,fileChanges:0,answer:'2 空'},[
    {command,exit_code:2,aggregated_output:'{"ok":false,"error":"ENOENT"}'},
    {command,exit_code:2,aggregated_output:'{"ok":false,"error":"尝试记录为空，无法统计成本"}'}
  ]);
  assert.equal(r.pass,true);
  assert.equal(r.pathFailures,1);
});
test('incomplete dual review evidence cannot pass',()=>{
  assert.equal(check({ok:false,stage:'pending',agreement:0.5,disputed:[2]},'node cli.cjs --stdout grade dir --review a b',{id:'review'}).pass,false);
});
