'use strict';
const path = require('node:path');
const assert = require('node:assert/strict');
const {randomInt} = require('node:crypto');
const f = require('../../lib/files.cjs');
function load(dir,rounds) {
  const setup = f.json(path.join(dir,'setup.json'));
  for (const [file,expected] of Object.entries(setup.inputs??{}))
    assert.equal(f.hash(file),expected,'复测输入已改变 '+file);
  assert.equal(rounds.length,3);
  const plan = f.json(path.join(setup.plan,'result.json'));
  const cases = f.json(path.join(dir,'cases.json'));
  assert.equal(f.hash(path.join(dir,'cases.json')),setup.caseHash);
  assert.equal(cases.length,10);
  assert.equal(plan.hashes['cases'],setup.caseHash);
  const sessions = new Set();
  let skill;
  return rounds.flatMap((base,r)=>{
    const rawBatch = typeof base==='object';
    const meta = rawBatch ? base : f.json(path.join(base,'result.json'));
    if (!rawBatch) {
    assert.equal(meta.stage,'live');
    assert.deepEqual(meta.plan,plan.hashes);
    for(const [name,hash] of Object.entries(meta.hashes))
      assert.equal(f.hash(path.join(base,name+'.json')),hash);
    }
    const sources = new Map();
    for (const {file,sha256} of meta.sources) {
    assert.equal(f.hash(file),sha256);
    sources.set(file,f.json(file).results.results);
    const doc = f.hash(path.join(path.dirname(file),'workspace/.agents/skills/skill-eval/SKILL.md'));
    if(setup.skillHash) assert.equal(doc,setup.skillHash,'现场 Skill 与候选不一致');
    skill ??= doc;
    assert.equal(doc,skill);
    }
    const metrics=rawBatch ? require('./recover.cjs').recover(setup,meta,cases) : f.json(path.join(base,'metrics.json'));
    if(!rawBatch) assert.equal(metrics.length,cases.length);
    return metrics.map((m,i)=>{
      const task=rawBatch?cases.find(c=>c.id===m.id):cases[i];
      assert.equal(m.id,task.id);
      assert(m.sessionId && !sessions.has(m.sessionId),'会话缺失或重复');
      sessions.add(m.sessionId);
      const response = sources.get(m.source.file)[m.source.index].response;
      assert.equal(response.output,m.answer);
      const raw = typeof response.raw === 'string' ? JSON.parse(response.raw) : response.raw;
      const commands = raw.items.filter(x=>x.type==='command_execution');
      const evidence = m.commandEvidence.map(({command,exitCode,skillContent},j)=>{
        assert.equal(command,commands[j].command);
        const text=commands[j].aggregated_output??'';
        const cli=/cli\.cjs/i.test(command);
        return {command:command.replace(/^.*? -Command /,'').slice(0,1500),exitCode,skillContent,
          ...(cli && {output:text.slice(0,1100),truncated:text.length>1100})};
      });
      const execution=require('./evidence.cjs').assess(m,commands);
      return {...m,execution,commandEvidence:evidence,round:r+1,skill,prompt:task.prompt,expected:task.expected};
    });
  });
}
function blind(dir,rounds) {
  const rows=load(dir,rounds);
  for(let i=rows.length-1;i>0;i--){
    const j=randomInt(i+1);
    [rows[i],rows[j]]=[rows[j],rows[i]];
  }
  const questions=rows.map(({prompt,expected,answer,commandEvidence,fileChanges},i)=>({
    n:i+1,prompt,expected,answer,commandEvidence,fileChanges
  }));
  f.save(dir,'blind.json',questions);
  f.save(dir,'key.json',rows.map(({round,id,sessionId},i)=>({n:i+1,round,id,sessionId})));
  f.save(dir,'study.json',{rounds:rounds.map(p=>typeof p==='object'?p:path.resolve(p)),hashes:['blind','key'].map(k=>f.hash(path.join(dir,k+'.json')))});
}
if(require.main===module) blind(process.argv[2],process.argv.slice(3));
module.exports={load,blind};
