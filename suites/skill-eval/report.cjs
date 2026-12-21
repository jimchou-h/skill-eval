'use strict';
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const f = require('../../lib/files.cjs');
const {vote} = require('../../lib/study.cjs');
const {load} = require('./blind.cjs');
const sum = (rows,k)=>rows.every(r=>Number.isFinite(r[k])) ? rows.reduce((s,r)=>s+r[k],0) : null;
function quantile(values,p) {
  if (!values.length || !values.every(Number.isFinite)) return null;
  const sorted = values.slice().sort((x,y)=>x-y);
  const index = p*(sorted.length-1), lo=Math.floor(index);
  return sorted[lo]+(sorted[Math.ceil(index)]-sorted[lo])*(index-lo);
}
function stats(rows) {
  const n=rows.length, count=fn=>rows.filter(fn).length;
  const passed=count(r=>r.score===2);
  const input=sum(rows,'input'),output=sum(rows,'output'),cached=sum(rows,'cached');
  const tokens=input===null||output===null?null:input+output;
  const ms=rows.map(r=>r.ms);
  return {n,passed,partial:count(r=>r.score===1),failed:count(r=>r.score===0),
    autoPass:count(r=>r.auto===true),falsePass:count(r=>r.auto===true&&r.score!==2),
    falseReject:count(r=>r.auto===false&&r.score===2),same:count(r=>r.first===r.second),
    commands:sum(rows,'commands'),read:count(r=>r.read),changes:sum(rows,'changes'),
    p50:quantile(ms,0.5),p90:quantile(ms,0.9),elapsedSum:sum(rows,'ms'),
    input,cached,uncached:input===null||cached===null?null:input-cached,output,tokens,
    perSuccess:passed&&tokens!==null?tokens/passed:null};
}
function stability(rows) {
  const groups=Array.from(new Set(rows.map(r=>r.id)),id=>rows.filter(r=>r.id===id));
  let pairs=0,same=0;
  for(const group of groups) for(let i=0;i<group.length;i++)
    for(const other of group.slice(i+1)){
      pairs++; same+=Number((group[i].score===2)===(other.score===2));
    }
  return {pairs,same,always:groups.filter(g=>g.every(x=>x.score===2)).length,
    never:groups.filter(g=>g.every(x=>x.score!==2)).length};
}
function report(dir,files) {
  const read=k=>f.json(path.join(dir,k+'.json'));
  const study=read('study');
  assert.deepEqual(study.hashes,['blind','key'].map(k=>f.hash(path.join(dir,k+'.json'))));
  const metrics=load(dir,study.rounds);
  const key=read('key'),blind=read('blind');
  assert(key.length===metrics.length && blind.length===metrics.length);
  assert.equal(new Set(key.map(x=>x.sessionId)).size,metrics.length);
  assert([2,3].includes(files.length));
  assert.equal(new Set(files.map(p=>fs.realpathSync(p))).size,files.length);
  const [a,b,tie]=files.map(p=>vote(p,key.length));
  assert(a.size===key.length&&b.size===key.length,'评分缺失');
  const diff=blind.filter(({n})=>a.get(n).score!==b.get(n).score);
  if(diff.length&&!tie){
    f.save(dir,'disputed.json',diff);
    console.log('只裁决以下原题号',diff.map(x=>x.n));process.exitCode=1;return;
  }
  assert((tie?.size??0)===diff.length&&diff.every(x=>tie.has(x.n)),'裁决题号不符');
  const rows=key.map(({n,id,round,sessionId})=>{
    const m=metrics.find(x=>x.sessionId===sessionId);
    assert(m&&m.id===id&&m.round===round);
    assert.equal(blind[n-1].answer,m.answer);
    const {auto,ms,input,cached,output,commandEvidence}=m;
    const read=commandEvidence.some(x=>x.skillContent);
    return {round,id,n,first:a.get(n).score,second:b.get(n).score,
      score:(tie?.get(n)??a.get(n)).score,textPass:auto,auto:m.execution.pass,
      evidenceReasons:m.execution.reasons.join('、'),ms,input,cached,output,
      commands:commandEvidence.length,read,changes:m.fileChanges,
      why1:a.get(n).reason,why2:b.get(n).reason,tie:tie?.get(n)?.reason??'',sessionId};
  }).sort((x,y)=>x.round-y.round||x.id.localeCompare(y.id));
  const group=k=>[...new Set(rows.map(r=>r[k]))].map(value=>({[k]:value,...stats(rows.filter(r=>r[k]===value))}));
  const summary={all:stats(rows),stability:stability(rows),rounds:group('round'),tasks:group('id'),
    skill:metrics[0].skill,votes:files.map(f.hash)};
  for(const round of summary.rounds){
    const base=study.rounds[round.round-1];
    const meta=typeof base==='object'?base:f.json(path.join(base,'result.json'));
    const stats=meta.sources.map(s=>f.json(s.file).results.stats);
    round.requests=stats.reduce((n,s)=>n+s.tokenUsage.numRequests,0);
    round.errors=sum(stats,'errors');
    assert.equal(round.n,round.requests-round.errors);
    if(!round.errors) assert.equal(round.tokens,stats[0].tokenUsage.total);
    round.durationMs=sum(stats,'durationMs');
  }
  summary.all.durationMs=sum(summary.rounds,'durationMs');
  summary.all.requests=sum(summary.rounds,'requests');
  summary.all.errors=sum(summary.rounds,'errors');
  summary.missing=study.rounds.flatMap(r=>r.missing??[]);
  f.save(dir,'scores.csv',f.csv(rows));
  f.save(dir,'scores.json',rows);
  f.save(dir,'summary.json',summary);
  f.save(dir,'metrics.md',markdown(summary));
  console.log(summary.all,summary.stability);
}
function markdown({all,rounds,tasks,stability:s}) {
  const sec=ms=>ms==null?'缺测':(ms/1000).toFixed(1);
  const val=n=>n==null?'缺测':Math.round(n).toLocaleString('en-US');
  const line=(r,name)=>'| '+[name,r.passed+'/'+r.n,r.partial,r.failed,r.autoPass,r.commands,
    sec(r.p50),sec(r.p90),val(r.input),val(r.cached),val(r.output),val(r.tokens),val(r.perSuccess)].join(' | ')+' |';
  return [
    '# skill-eval 现场结果',
    '',
    '共 '+all.requests+' 次请求，其中 '+all.errors+' 次执行错误。以下统计仅含 '+all.n+' 份有效答卷，完整交付 '+all.passed+' 次。两人原始评分相同 '+all.same+' 次。自动断言误放 '+all.falsePass+' 次，误拒 '+all.falseReject+' 次。',
    '',
    '有记录的轮次全部通过 '+s.always+' 题，均未满分 '+s.never+' 题。满分状态两两一致 '+s.same+'/'+s.pairs+'。各批运行时长合计 '+sec(all.durationMs)+' 秒。',
    '',
    '| 分组 | 满分 | 部分 | 失败 | 自动通过 | 命令 | P50 秒 | P90 秒 | 输入 | 其中缓存 | 输出 | 总 Token | 每成功交付 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    line(all,'全部'),...rounds.map(r=>line(r,'第 '+r.round+' 轮')),...tasks.map(r=>line(r,r.id)),
    '',
    '命令按 SDK 的 command_execution 事件计。缓存已包含于输入。每成功交付消耗包含未满分尝试。时长仅计 Promptfoo 的批次，不含准备与评审。',
    '',
    '[评分依据](scores.csv) · [完整统计](summary.json)',''
  ].join('\n');
}
if(require.main===module) report(process.argv[2],process.argv.slice(3));
module.exports={report,stats,stability};
