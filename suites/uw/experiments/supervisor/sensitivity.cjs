// Secondary only. Use the same robustness adjustments for controls and all mutants, both arms.
const fs=require('fs'),p=require('path'),cp=require('child_process'),assert=require('assert/strict')
const base=p.resolve(process.argv[2]),rows=require(p.join(base,'rows.json'))
const work=fs.mkdtempSync(p.join(base,'sensitivity-'))
const old=require('../../../../examples/team/tasks.json'),long=require('./long.cjs')
const {verify}=require('../../../../lib/team.cjs')
const samples=[]
for(const r of rows){
 const source=p.join(r.dir,'case-1/workspace'),folder=p.join(work,r.round+'-'+r.id+'-'+r.arm)
 fs.mkdirSync(folder)
 for(const f of ['test.cjs','tasks.md'])fs.copyFileSync(p.join(source,f),p.join(folder,f))
 fs.utimesSync(p.join(folder,'tasks.md'),1,1)
 const task=r.id==='batch'?long.task:old.find(t=>t.id===r.id)
 const versions=r.id==='batch'?long.variants:require('../../../../examples/team/mutations.cjs').variants(old.indexOf(task))
 const outcomes=versions.map((v,i)=>{
  const code={...v}
  if(r.id==='batch')code['solution.cjs']=code['solution.cjs'].replace('for(const r of rows){','for(const r of rows){let owner;try{owner=r?.owner}catch{continue}').replace('r.owner!==u','owner!==u')
  if(r.id==='modules')code['policy.cjs']=code['policy.cjs'].replace('=>','=>{try{return ')+'}catch{return false}}'
  for(const [f,s] of Object.entries(code))fs.writeFileSync(p.join(folder,f),s)
  if(r.arm==='baseline'&&r.round===1)assert.equal(verify(task,folder).every(c=>c.pass),i===0)
  const res=cp.spawnSync(process.execPath,['--permission','--allow-fs-read='+folder,'test.cjs'],{cwd:folder,env:{SystemRoot:process.env.SystemRoot||''},encoding:'utf8',windowsHide:true,timeout:6000})
  if(res.status===0&&res.stdout.includes('CHECK_OK'))return 'green'
  return /AssertionError|ERR_ASSERTION|TypeError: Cannot read properties of undefined/.test(res.stderr)?'caught':'unknown'
 })
 const caught=outcomes[0]==='green'&&!outcomes.includes('unknown')?outcomes.filter(x=>x==='caught').length:null
 samples.push({round:r.round,id:r.id,arm:r.arm,outcomes,caught})
}
fs.writeFileSync(p.join(work,'results.json'),JSON.stringify(samples,null,2))
console.log(work,samples.filter(x=>x.caught!==3))
