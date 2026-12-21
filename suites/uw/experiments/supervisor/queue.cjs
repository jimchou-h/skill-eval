const fs=require('fs'),p=require('path'),cp=require('child_process'),assert=require('assert/strict')
const [dir,arg,version]=process.argv.slice(2),r=Number(arg)
assert(version===undefined||version==='v63')
assert([1,2,3].includes(r))
const pathToPlan=p.join(dir,'round'+r+'.jsonl')
const fd=fs.openSync(pathToPlan,'wx')
const log=o=>fs.writeSync(fd,JSON.stringify(o)+'\n')
const tasks=['expiry','modules','batch']
for(let i=0;i<3;i++){
 const id=tasks[(r-1+i)%3]
 const oldFirst=version==='v63'?(tasks.indexOf(id)+r)%2:(i+r)%2
 for(const arm of (oldFirst?['baseline','candidate']:['candidate','baseline'])){
  log({id,arm,start:Date.now()})
  const parent=arm==='candidate'&&version==='v63'?p.join(__dirname,'../v63'):__dirname
  const res=cp.spawnSync(process.execPath,['cli.cjs','pf','team',p.join(dir,'tasks.json'),id,p.join(parent,arm,'unified-dev-workflow'),'--model','hy4flash'],{encoding:'utf8',windowsHide:true,maxBuffer:4194304})
  const run=res.stdout?.trim().split(/\r?\n/)[0]
  const row={id,arm,run,status:res.status,finish:Date.now()}
  log(row);console.log(r,id,arm,res.status,p.basename(run||''))
  if(!run||!fs.existsSync(p.join(run,'codebuddy-1.json'))){console.log((res.stderr||'').slice(-180));continue}
  const m=JSON.parse(fs.readFileSync(p.join(run,'codebuddy-1.json')))
  assert(m.verification.leases.length<=3 && m.models.every(x=>/^hy4-?flash$/.test(x)))
 }
}
