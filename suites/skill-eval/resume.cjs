'use strict';
// Validate the partial study and create a new directory. Only --live spends quota.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const assert=require('node:assert/strict');
const f=require('../../lib/files.cjs');
const {load}=require('./blind.cjs');
const {create}=require('./recover.cjs');
const [source,mode]=process.argv.slice(2);
assert(source && ['--plan','--live'].includes(mode),'resume.cjs <partial-dir> --plan | --live');
const dir=path.resolve(source);
const root=path.resolve(__dirname,'../..');
process.chdir(root);
const setup=f.json(path.join(dir,'setup.json'));
const {rounds}=f.json(path.join(dir,'study.json'));
const rows=load(dir,rounds);
const {missing,sources}=rounds[2];
assert(missing?.length && missing.length+rows.length===30,'没有可补跑的第三轮缺口');
assert.equal(f.hash(path.join(setup.skill,'SKILL.md')),setup.skillHash);
const cases=path.join(dir,'cases.json');
function run(op,...extra){
  const r=cp.spawnSync(process.execPath,['cli.cjs','pf',op,cases,missing.join(','),...extra],{encoding:'utf8'});
  const base=r.stdout.split(/\r?\n/)[0];
  console.log(op,base);
  assert([0,1].includes(r.status),r.stderr);
  return base;
}
console.log(missing);
const plan=run('plan');
const expected=f.json(path.join(setup.plan,'config.json'));
expected.tests=expected.tests.filter(t=>missing.includes(t.description.slice(5)));
assert.deepEqual(f.json(path.join(plan,'config.json')),expected);
if(mode==='--live'){
  const out=fs.mkdtempSync(path.join(root,'runs/self-resumed-'));
  console.log(out);
  for(const file of ['cases.json','setup.json'])fs.copyFileSync(path.join(dir,file),path.join(out,file));
  const live=run('live',setup.skill);
  const raw=f.json(path.join(live,'result.json')).sources[0].file;
  create(out,rounds[0],rounds[1],...sources.map(x=>x.file),raw);
}
