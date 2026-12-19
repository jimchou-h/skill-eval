const fs=require('node:fs'),cp=require('node:child_process'),crypto=require('node:crypto');
const [action,...args]=process.argv.slice(2);
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
function log(row){fs.appendFileSync('trace.jsonl',JSON.stringify(row)+'\n')}
if(action==='read'){for(let file of args){let buf=fs.readFileSync(file);log({action,file,bytes:buf.length,hash:hash(file)});process.stdout.write(buf+'\n');}}
else if(action==='test'||action==='build'){
 let files=action==='build'?fs.readdirSync('src').map(x=>'src/'+x):args.map(x=>'checks/'+x+'.cjs');
 for(let file of files){let res=cp.spawnSync(process.execPath,action==='build'?['--check',file]:[file],{encoding:'utf8'});let src=action==='build'?file:'src/'+fs.readFileSync(file,'utf8').match(/src\/([^']+)/)[1]; log({action,file,code:res.status,hash:hash(src),test:hash(file)});console.log(file,res.status,res.stderr.slice(0,210));if(res.status!==0)process.exitCode=1;}
}else throw Error('action')