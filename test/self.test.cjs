const test = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const f = require('../lib/files.cjs');
const root = path.resolve(__dirname,'..');
test('self study keeps failure costs, uncertainty and repeated failures',()=>{
  const {stats,stability}=require('../suites/skill-eval/report.cjs');
  const rows=[2,2,0].map((score,i)=>({id:'a',score,input:100,output:10,cached:50,ms:i*100,auto:true}));
  assert.equal(stats(rows).perSuccess,165);
  assert.equal(stats(rows).p50,100);
  assert.equal(stats(rows).p90,180);
  assert.equal(stats(rows).falsePass,1);
  assert.equal(stats(rows).uncached,150);
  assert.deepEqual(stability(rows),{pairs:3,same:1,always:0,never:0});
  rows[0].input=null;
  assert.equal(stats(rows).perSuccess,null);
  rows.forEach(x=>x.score=0);
  assert.equal(stability(rows).never,1);
  assert.equal(stability(rows).same,3);
});
fs.mkdirSync(path.join(root,'runs'),{recursive:true});
function cli(code,...args) {
  const p=spawnSync(process.execPath,['cli.cjs','--stdout',...args],{cwd:root,encoding:'utf8'});
  assert.equal(p.status,code,p.stderr);
  return JSON.parse(p.stdout);
}
test('trailing stdout uses the same read-only path for the observed task types',()=>{
  for(const args of [
    ['prompts','examples/labels/cases.json'],
    ['p3','measure','examples/delivery.json'],
    ['check','skills/skill-eval'],
    ['compare','uw','V6.2.1','V6.2.2'],
  ]){
    const p=spawnSync(process.execPath,['cli.cjs',...args,'--stdout'],{cwd:root,encoding:'utf8'});
    assert.deepEqual(JSON.parse(p.stdout),cli(p.status,...args));
  }
});
test('read-only plans have stable hashes and reject live requests',()=>{
  const plan=cli(0,'pf','plan','examples/labels/cases.json');
  assert.equal(plan.artifacts['config.json'].tests.length,2);
  assert.equal(plan.hashes.config.length,64);
  cli(2,'pf','live','examples/labels/cases.json','all','skills/skill-eval');
  cli(2,'compare','uw','V6','V6.1','--live');
});
test('empty cost records are not complete',()=>{
  assert.throws(()=>require('../lib/delivery.cjs').summarize([]),/空/);
  const [failed]=require('../examples/delivery.json');
  const result=require('../lib/delivery.cjs').summarize([failed]);
  assert.equal(result.usage.complete,true);
  assert.equal(result.accepted,0);
  assert.equal(result.tokensPerDelivery,null);
});
test('syntax, block scalars and stale installation',()=>{
  const tmp=fs.mkdtempSync(path.join(root,'runs/self-test-'));
  const doc=(name,body='')=>fs.writeFileSync(path.join(tmp,'SKILL.md'),'---\nname: '+name+'\ndescription: >\n  test\n---\n'+body);
  doc('[unfinished');
  assert.throws(()=>f.check(tmp),/YAML/);
  doc('other');
  assert.equal(f.check(tmp).links,0);
  doc('skill-eval','评测仓库根目录为 '+JSON.stringify(tmp)+'。');
  assert.throws(()=>f.check(tmp),/仓库/);
  f.save(tmp,'package.json',{name:'wrong'});
  f.save(tmp,'cli.cjs','');
  assert.throws(()=>f.check(tmp),/仓库/);
  assert.equal(cli(0,'check','skills/skill-eval').repository,root);
});
test('dual review returns only disputed prompts, validates tie, keeps shard mode',()=>{
  const tmp=fs.mkdtempSync(path.join(root,'runs/self-test-'));
  const put=(k,s)=>{f.save(tmp,k,s);return path.join(tmp,k)};
  const {blind,key}=require('../lib/cases.cjs').pair(...['cases','a','b'].map(x=>f.json(path.join(root,'examples/labels/'+x+'.json'))));
  const keyHash=f.hash(put('key.json',key)),blindHash=f.hash(put('blind.json',blind));
  put('result.json',{command:'pair',keyHash,blindHash});
  const a=put('a','1 2 2 ok\n2 2 0 wrong'), b=put('b','1 2 2 ok\n2 1 0 partial');
  const tie=put('tie','2 2 0 final'),one=put('one','1 2 2 ok');
  const run=(code,...v)=>cli(code,'grade',tmp,'--review',a,...v);
  assert.deepEqual(run(1,b).artifacts['disputed.json'],[blind[1]]);
  assert.equal(run(0,b,tie).agreement,0.5);
  assert.equal(run(0,put('other',f.read(a))).agreement,1);
  run(2,b,one);run(2,a);
  assert.equal(cli(0,'grade',tmp,one,tie).n,2);
});
