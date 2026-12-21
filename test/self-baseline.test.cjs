'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),cp=require('node:child_process');
const {frozen}=require('../suites/skill-eval/compare.cjs');
const root=path.resolve(__dirname,'..');
test('legacy installer and switcher leave a different entry untouched',t=>{
  const home=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'eval-test-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const file=path.join(home,'skills/skill-eval/SKILL.md');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const text='DevKit entry with SKILL_EVAL_HOME';
  fs.writeFileSync(file,text);
  for(const script of ['install-skill','switch-skill']){
    const result=cp.spawnSync(process.execPath,['scripts/'+script+'.cjs','v1'],
      {cwd:root,env:{...process.env,CODEX_HOME:home},encoding:'utf8'});
    assert.equal(result.status,1);
    assert.match(result.stderr,/未覆盖/);
    assert.equal(fs.readFileSync(file,'utf8'),text);
  }
});
test('versioned self baseline reproduces all and partial comparisons',()=>{
  for (const v of ['v1','v2']){
    assert.deepEqual(frozen(v),require('../suites/skill-eval/baselines/'+v+'.json'));
    assert.equal(frozen(v,new Set(['2/gate'])).all.n,1);
  }
  assert.equal(frozen('v2').stable.always,10);
});
test('global switch supports exact rollback and refuses local edits',()=>{
  fs.mkdirSync(path.join(root,'runs'),{recursive:true});
  const home=fs.mkdtempSync(path.join(root,'runs/switch-test-'));
  function run(script,...args){
    return cp.spawnSync(process.execPath,['scripts/'+script+'.cjs',...args],
      {cwd:root,env:{...process.env,CODEX_HOME:home},encoding:'utf8'});
  }
  assert.equal(run('install-skill').status,0);
  const file=path.join(home,'skills/skill-eval/SKILL.md');
  const initial=fs.readFileSync(file,'utf8');
  for(const v of ['v1','v2','v1','v1','v2']){
    const r=run('switch-skill',v);
    assert.equal(r.status,0,r.stderr);
    assert(run('switch-skill','status').stdout.startsWith(v+' '));
    assert.equal(fs.readFileSync(file,'utf8')===initial,v==='v2');
  }
  fs.appendFileSync(file,'local change');
  assert.notEqual(run('switch-skill','v1').status,0);
  assert.equal(fs.readFileSync(file,'utf8'),initial+'local change');
});
