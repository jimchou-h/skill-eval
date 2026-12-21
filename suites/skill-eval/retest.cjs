'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const assert=require('node:assert/strict');
const f=require('../../lib/files.cjs');
const root=path.resolve(__dirname,'../..');
process.chdir(root);
const node=(args,env=process.env)=>cp.execFileSync(process.execPath,args,{encoding:'utf8',env}).split(/\r?\n/)[0];
const pinned=!process.argv[2];
const base=pinned?node(['suites/skill-eval/prepare.cjs']):path.resolve(process.argv[2]);
const setup=f.json(path.join(base,'setup.json'));
const dir=fs.mkdtempSync(path.join(root,'runs/self-retest-'));
const cases=path.join(dir,'cases.json');
fs.copyFileSync(path.join(base,'cases.json'),cases);
assert.equal(f.hash(cases),setup.caseHash);
assert.equal(f.hash(path.join(__dirname,'tasks.json')),setup.sourceHash);
node(['scripts/install-skill.cjs'],{...process.env,CODEX_HOME:dir});
const skill=path.join(dir,'skills/skill-eval');
const check=node(['cli.cjs','check',skill]);
const plan=node(['cli.cjs','pf','plan',cases,'all']);
assert.deepEqual(f.json(path.join(plan,'result.json')).hashes,f.json(path.join(setup.plan,'result.json')).hashes);
const inputRoot=setup.inputRoot||setup.base||base;
const inputs=['partial.json','manual.json','empty.json','malformed/SKILL.md','moved/SKILL.md','j1.txt','j2.txt'].map(x=>path.join(inputRoot,x));
inputs.push(...['result','key','blind'].map(x=>path.join(setup.pair,x+'.json')));
inputs.push(...['examples/labels/cases.json','examples/labels/a.json','examples/labels/b.json','examples/delivery.json','cli.cjs','suites/skill-eval/evidence.cjs'].map(x=>path.resolve(x)));
let baselineVersion;
if(pinned){
  const file=path.join(__dirname,'baselines/manifest.json');
  const manifest=f.json(file);
  baselineVersion=manifest.active;
  assert.equal(manifest.source,setup.sourceHash,'基线题库已改变');
  assert.deepEqual(f.json(path.join(plan,'config.json')).providers,manifest.config);
  // The shared runner additionally exports two existing helpers. Verify all other bytes.
  const runner='lib/pf-runner.cjs';
  const source=f.read(runner).replace('module.exports = { runLive, isolatedSkill, inlineTests };','module.exports = { runLive };');
  assert.equal(require('node:crypto').createHash('sha256').update(source).digest('hex'),manifest.runner,'基线环境已改变 '+runner);
  inputs.push(runner);
  for(const [name,h] of Object.entries({...manifest.fixtures,'suites/skill-eval/evidence.cjs':manifest.evidence}))
    assert.equal(f.hash(name),h,'基线环境或判据已改变 '+name);
  inputs.push(file,path.join(__dirname,'baselines',baselineVersion+'.json'));
  require('./compare.cjs').frozen(baselineVersion);
}
f.save(dir,'setup.json',{...setup,base,inputRoot,baselineVersion,plan,skill,check,skillHash:f.hash(path.join(skill,'SKILL.md')),
  inputs:Object.fromEntries(inputs.map(x=>[x,f.hash(x)]))});
console.log(dir);
console.log(plan);
