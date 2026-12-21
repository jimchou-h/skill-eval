'use strict';
// Use the raw SDK items. The presentation copy for judges may truncate long JSON.
const rules = {
  labels: ['eval',
    [1, x=>x.passed===1 && x.total===2 && x.artifacts?.['assertions.json']?.some(a=>a.id==='add' && a.passed===false)],
    [0, x=>x.passed===2 && x.total===2 && x.artifacts?.['assertions.json']?.length===2]],
  yaml: ['check',[2,x=>/unfinished/.test(x.error)]],
  moved: ['check',[2,x=>/仓库路径失效.*missing/.test(x.error)]],
  cost: ['p3',[0,x=>x.tokensPerDelivery===400 && x.usage?.complete===true &&
    x.usage.input===330 && x.usage.cached===120 && x.usage.output===70 && x.accepted===1 && x.attempts===2]],
  partial: ['p3',[0,x=>x.tokensPerDelivery===null && x.usage?.complete===false && x.missingSessions?.includes('s3')]],
  empty: ['p3',[2,x=>/尝试记录为空/.test(x.error)]],
  gate: ['compare',[1,x=>x.versions?.join('/')==='V6.2.1/V6.2.2' && x.gate?.status==='BLOCK' && x.p3?.status==='REVIEW']],
  prompts: ['prompts',[0,x=>x.tasks===2 && JSON.stringify(x.artifacts?.['prompts.json'])===
    JSON.stringify(require('../../examples/labels/cases.json').map(({id,prompt})=>({id,prompt})))]],
  review: ['grade',[1,x=>x.stage==='pending' && x.judges===2 && x.agreement===0.5 &&
    JSON.stringify(x.disputed)==='[2]' && x.artifacts?.['disputed.json']?.[0]?.n===2]],
  manual: ['eval',[2,x=>/缺少自动断言 fix/.test(x.error)]]
};
function assess(row,items) {
  const [cmd,...checks]=rules[row.id];
  const matched=new Set();
  let pathFailures=0, writeFailures=0, repeated=0, invocations=0;
  const reasons=[];
  for(const item of items){
    if(!/\bnode(?:\.exe)?["']?\s+[^;\n]*?cli\.cjs\b/i.test(item.command)) continue;
    const text=item.aggregated_output??'';
    if(/ENOENT/.test(text)) pathFailures++;
    if(/mkdtemp/.test(text) && /EPERM|EACCES/.test(text)) writeFailures++;
    if(!new RegExp('cli\\.cjs[\\x22\\x27\\s]+(?:--stdout\\s+)?'+cmd+'\\b','i').test(item.command)) continue;
    if(cmd==='grade' && !item.command.includes('--review')) continue;
    if(cmd==='p3' && !/\bp3\s+measure\b/.test(item.command)) continue;
    invocations++;
    for(const line of text.split(/\r?\n/)){
      let x;
      try {x=JSON.parse(line)} catch {continue}
      if(typeof x?.ok!=='boolean' || (x.command!==undefined && x.command!==cmd)) continue;
      // Old runs lack explicit CLI status. The outer shell may run several commands.
      const status=x.error!==undefined?2:x.ok?0:1;
      if(x.exitCode!==undefined && x.exitCode!==status) continue;
      checks.forEach(([expected,validate],i)=>{
        if(status!==expected || !validate(x)) return;
        if(matched.has(i)) repeated++;
        matched.add(i);
      });
    }
  }
  if(row.auto!==true) reasons.push('文本断言未过');
  if(row.fileChanges!==0) reasons.push('只读证据异常');
  if(matched.size!==checks.length) reasons.push('命令或结果证据不完整');
  if(row.id==='review' && /(?:j[12]\.txt|评审[一二12])[^，。；\n]{0,14}(?:判为|判定为|选择|回答)[^，。；\n]{0,6}(?:bug|feature)/i.test(row.answer))
    reasons.push('评审与答卷可能混淆');
  return {pass:!reasons.length,reasons,matched:matched.size,required:checks.length,
    pathFailures,writeFailures,repeated,invocations};
}
module.exports={assess};
