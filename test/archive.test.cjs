'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const p = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { json } = require('../lib/files.cjs');
const repo = p.resolve(__dirname,'..');
function setup(t) {
  const root = fs.mkdtempSync(p.join(os.tmpdir(),'skill-hist-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const suites = p.join(root,'suites');
  const write = (name,data) => {
    const f = p.join(root,name);
    fs.writeFileSync(f,typeof data==='string'?data:JSON.stringify(data));
    return f;
  };
  function run(code,...args) {
    const child = spawnSync(process.execPath,[p.join(repo,'cli.cjs'),...args],{
      cwd:root,encoding:'utf8',env:{...process.env,SKILL_EVAL_SUITES:suites}
    });
    assert.equal(child.status,code,child.stderr+child.stdout);
    if (code===2 || args[0]==='--stdout') return child.stdout;
    const dir=child.stdout.split(/\r?\n/)[0];
    const result=json(p.join(dir,'result.json'));
    return {dir,result,archive:result.archive,location:result.archive&&p.join(suites,result.archive.path)};
  }
  const skill=write('SKILL.md','---\nname: sample-tool\ndescription: Test\n---\n# Sample');
  const bank=[{id:1,prompt:'question',expected:'yes',checks:{equals:'yes'}}];
  const cases=write('test-prompts.json',bank);
  const answers=write('answers.json',[{id:1,answer:'yes'}]);
  return {root,suites,write,run,skill,cases,answers,bank};
}

test('archive keeps every attempt, detects edits and never silently promotes a regression',t=>{
  const {run,cases,answers,write,bank,suites}=setup(t);
  run(0,'--stdout','eval',cases,answers);
  assert(!fs.existsSync(suites));
  const a=run(0,'eval',cases,answers);
  assert.match(a.archive.version,/^sha256-/);
  assert.equal(a.archive.skill,'sample-tool');
  assert.equal(a.archive.baseline,a.archive.id);
  write('answers.json',[{id:1,answer:'no'}]);
  const b=run(1,'eval',cases,answers);
  assert.notEqual(b.archive.id,a.archive.id);
  assert.equal(b.archive.baseline,a.archive.id);
  assert.deepEqual(json(p.join(b.location,'comparison.json')).scores.regressed,['1']);
  write('SKILL.md','---\nname: sample-tool\nversion: 2.1.0\n---\n# Skill');
  write('test-prompts.json',[{...bank[0],fixture:'new'}]);
  const c=run(1,'eval',cases,answers);
  assert.equal(c.archive.version,'2.1.0');
  assert.deepEqual(json(p.join(c.location,'comparison.json')).cases.changed,['1']);
  run(0,'archive','promote','sample-tool',c.archive.id);
  const list=run(0,'archive','list','sample-tool').result;
  assert.equal(list.runs.length,3);
  assert.equal(list.baselines.auto,c.archive.id);
  assert.equal(json(p.join(a.location,'review.json')).rows[0].answer,'yes');
  fs.appendFileSync(p.join(a.location,'review.json'),' ');
  run(2,'archive','list','sample-tool');
  run(2,'archive','list','../bad');
});

test('import inherits skill, unchecked work stays pending and semantic review appends',t=>{
  const {root,run,write,bank}=setup(t);
  write('test-prompts.json',[...bank,{id:2,prompt:'q',expected:'a'}]);
  const plan=run(0,'pf','plan','test-prompts.json','2','--skill',root);
  const config=json(p.join(plan.dir,'config.json'));
  const file=write('response.json',{results:{results:[{
    testCase:config.tests[0],provider:{id:config.providers[0].id},success:true,
    response:{output:'hello',tokenUsage:{prompt:41,cached:30,completion:3}}
  }]}});
  const attempt=run(1,'pf','import',plan.dir,file);
  assert.equal(attempt.archive.baseline,null);
  assert.equal(json(p.join(attempt.location,'bank.json')).length,2);
  assert.equal(json(p.join(attempt.location,'cases.json')).length,1);
  run(2,'archive','promote','sample-tool',attempt.archive.id);
  const score=write('marks.json',[{id:2,grade:'partial',reason:'incomplete'}]);
  const result=run(0,'archive','review','sample-tool',attempt.archive.id,score);
  assert.equal(result.archive.baseline,result.archive.id);
  assert.equal(json(p.join(result.location,'review.json')).rows[0].cached,30);
  assert.equal(json(p.join(attempt.location,'review.json')).rows[0].grade,'unchecked');
});

test('versioned UW semantic baseline is read without rewriting the frozen archive',t=>{
  const {run,suites,cases,answers,write}=setup(t);
  fs.cpSync(p.join(repo,'suites/uw/regression'),p.join(suites,'uw/regression'),{
    recursive:true,filter:f=>p.basename(f)!=='history'
  });
  write('SKILL.md','---\nname: unified-dev-workflow\n---\n# Example · V6.9.3');
  const pair=run(0,'pair',cases,answers,answers);
  const grade=run(0,'grade',pair.dir,write('votes.txt','1 2 2 ok'));
  assert.equal(grade.archive.version,'V6.9.3');
  assert.equal(grade.archive.baseline,'V6.9.2');
  const list=run(0,'archive','list','uw').result;
  assert.equal(list.legacy['V6.9.2'].count,110);
  assert.deepEqual(list.legacy['V6.9.2'].results,[13,2,0]);
  assert.equal(list.runs.length,1);
  run(0,'archive','promote','uw',grade.archive.id);
  assert.equal(run(0,'archive','promote','uw','V6.9.2').result.previous,grade.archive.id);
});


test('proposal is offline, prioritizes regressions and respects requested size',t=>{
  const {root,run,write,bank,cases,answers,suites}=setup(t);
  const plan=(...args)=>JSON.parse(run(0,'--stdout','propose',root,...args));
  assert.equal(plan().requiresConfirmation,true);
  assert.equal(plan().estimatedCalls,1);
  assert(!fs.existsSync(suites));
  write('answers.json',[{id:1,answer:'no'}]);
  run(1,'eval',cases,answers);
  write('SKILL.md','---\nname: sample-tool\nversion: 2.0.0\n---\n# Example');
  write('test-prompts.json',[{...bank[0],id:2},...bank]);
  const proposal=plan('1');
  assert.deepEqual(proposal.retry,['1']);
  assert.deepEqual(proposal.added,['2']);
  assert.deepEqual(proposal.ids,['1']);
  assert.equal(run(0,'archive','list','sample-tool').result.runs.length,1);
  run(2,'--stdout','propose',root,'0');
  fs.unlinkSync(cases);
  assert.equal(plan().needsCases,true);
});
