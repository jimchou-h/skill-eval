'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const f=require('../../lib/files.cjs');
const {load}=require('./blind.cjs');
const {stats,stability}=require('./report.cjs');

function record(dir,selection) {
  const get=k=>f.json(path.join(dir,k+'.json'));
  const study=get('study'), scores=get('scores'), summary=get('summary');
  const metrics=load(dir,study.rounds);
  assert.equal(scores.length,metrics.length);
  const rows=metrics.filter(m=>!selection||selection.has(m.round+'/'+m.id)).map(m=>{
    const s=scores.find(x=>x.sessionId===m.sessionId);
    assert(s && s.id===m.id && s.round===m.round && [0,1,2].includes(s.score));
    const {pass,reasons,pathFailures,writeFailures,repeated,invocations}=m.execution;
    const count=re=>m.commands.filter(c=>re.test(c)).length;
    const envRepeats=Math.max(0,count(/package\.json/i)-1)+Math.max(0,count(/node\s+(?:--version|-v)\b/i)-1);
    return {round:m.round,id:m.id,sessionId:m.sessionId,score:s.score,first:s.first,second:s.second,
      input:m.input,cached:m.cached,output:m.output,ms:m.ms,commands:m.commands.length,
      changes:m.fileChanges,read:m.commandEvidence.some(x=>x.skillContent),
      text:m.auto,auto:pass,reasons:reasons.join('、'),pathFailures,writeFailures,repeated,invocations,envRepeats,
      docs:count(/docs[\\/]/i),skillReads:count(/SKILL\.md/i)};
  });
  return summarize(rows,summary,selection,metrics[0].skill);
}
function frozen(version,selection) {
  const dir=path.join(__dirname,'baselines');
  const manifest=f.json(path.join(dir,'manifest.json'));
  assert([manifest.active,manifest.previous].includes(version));
  const file=path.join(dir,version+'.json');
  assert.equal(f.hash(file),manifest.frozen[version+'.json'],'基线记录不符');
  const data=f.json(file);
  const rows=data.rows.filter(x=>!selection||selection.has(x.round+'/'+x.id));
  return summarize(rows,data,selection,data.skill);
}
function summarize(rows,summary,selection,skill) {
  const aggregate=group=>{
    const sum=k=>group.reduce((n,r)=>n+r[k],0);
    const count=fn=>group.filter(fn).length;
    return {...stats(group),points:sum('score'),textPass:count(r=>r.text),
      textFP:count(r=>r.text&&r.score<2),textFN:count(r=>!r.text&&r.score===2),
      pathFailures:sum('pathFailures'),writeFailures:sum('writeFailures'),
      affected:count(r=>r.pathFailures+r.writeFailures>0),repeated:sum('repeated'),
      envRepeats:sum('envRepeats'),docs:sum('docs'),skillReads:sum('skillReads'),invocations:sum('invocations')};
  };
  const all=aggregate(rows);
  if(!selection) for (const k of ['n','tokens','commands','passed','input','cached','output','p50','p90']) assert.equal(all[k],summary.all[k],k);
  const groups=k=>[...new Set(rows.map(r=>r[k]))].map(v=>({[k]:v,...aggregate(rows.filter(r=>r[k]===v))}));
  return {rows,all:{...all,durationMs:selection?null:summary.all.durationMs},stable:stability(rows),rounds:groups('round'),tasks:groups('id'),skill};
}
function compare(dir) {
  const setup=f.json(path.join(dir,'setup.json'));
  assert(setup.base,'需要 retest.cjs 生成的实验目录');
  for(const [file,expected] of Object.entries(setup.inputs)) assert.equal(f.hash(file),expected,file);
  const candidate=record(dir);
  const selected=new Set(candidate.rows.map(x=>x.round+'/'+x.id));
  const selection=selected.size===30?null:selected;
  const old=setup.baselineVersion?frozen(setup.baselineVersion,selection):record(setup.base,selection);
  if(setup.baselineVersion) {
    const digest=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
    const prior=new Set(old.rows.map(x=>x.sessionId));
    assert(!candidate.rows.some(x=>prior.has(digest(x.sessionId))),'复用了基线会话');
  }
  assert.equal(old.rows.length,selected.size);
  assert.equal(setup.skillHash,candidate.skill);
  assert.equal(f.hash(path.join(setup.base,'cases.json')),setup.caseHash);
  const rows=[...old.rows.map(x=>({version:'baseline',...x})),...candidate.rows.map(x=>({version:'candidate',...x}))];
  assert.equal(new Set(rows.map(x=>x.sessionId)).size,selected.size*2);
  f.save(dir,'comparison.csv',f.csv(rows));
  delete old.rows;
  delete candidate.rows;
  f.save(dir,'comparison.json',{old,candidate});
  console.log({old:old.all,candidate:candidate.all,stability:[old.stable,candidate.stable]});
}
if(require.main===module) compare(process.argv[2]);
module.exports={record,compare,frozen};
