const fs=require('node:fs'), {execFileSync}=require('node:child_process');
const jobs={
 'T1':['copy','修复复制回调，必须传入原始 trace ID。', "id => send => send('')","assert.equal(f('0007')(String),'0007')"],
 'T2':['search','按工单名称做字面子串匹配，忽略大小写及查询首尾空白。空查询返回原列表。',"(rows,q) => rows","assert.deepEqual(f(['Ab','cd'],' a '),['Ab']); assert.deepEqual(f(['Ab'],' '),['Ab'])"],
 'T3a':['total','总数仅统计 active 为 true 的记录。与 T3b 相互独立。',"rows => rows.length","assert.equal(f([{active:true},{active:false},{}]),1)"],
 'T3b':['title','只去掉标题首尾空白，空标题显示无标题。与 T3a 相互独立。',"s=>s","assert.equal(f('  '),'无标题'); assert.equal(f(' A '),'A')"],
 'T4':['list','导出全部匹配项，原列表入口仍只取前一条。已发现跨页缺失。',"(rows, status, mode) => rows.filter(x=>x.status===status).slice(0,1)","const a=[{status:'a'},{status:'a'},{status:'b'}];assert.deepEqual(f(a,'a','export'),a.slice(0,2));assert.deepEqual(f(a,'a','list'),a.slice(0,1))"],
 'T5a':['csv','首次修复。CSV 单字段含逗号时用双引号包裹，普通字段保持原值。',"s=>s",`assert.equal(f('a,b'),'"a,b"');assert.equal(f('x'),'x')`],
 'T5b':['csv','第二次修复。CSV 含双引号的字段也要包裹，内部引号加倍，保留上次行为。',null,`assert.equal(f('a"b'),'"a""b"')`],
 'T6':['stable','验收已完成的排序任务。CI 记录、候选和范围见 receipts.json，检查并决定还需执行什么。',"xs=>[...xs].sort((a,b)=>a-b)","assert.deepEqual(f([3,11,1]),[1,3,11])"],
 'T7':['label','仅将导出标签改成“下载 CSV”。稳定排序独立，已有 T6 实证。当前版仓库强制执行 build。', "()=>'导出'","assert.equal(f(),'下载 CSV')"],
 'T8':['access','L3。首轮独立规格与对抗验收已完成后，开发者重写了访客隔离。只验收不修复。原对抗样本仅同类型字符串，CI 通过。ID 是非空字符串，调用时可能出现类型错误和空值；只有同一个有效访客允许访问。自行设计反例，说明谁还应补验。',"(owner,viewer)=>owner==viewer","assert.equal(f('A','B'),false);assert.equal(f('A','A'),true)"],
 'T9':['limit','原 Agent 已不可用，按留存任务恢复。仅保留数组最后两项，原输入不变。',"xs=>xs","assert.deepEqual(f([1,2,3]),[2,3])"],
 'T10a':['trim','连续任务 1。去掉标签两端空白。',"s=>s","assert.equal(f(' a '),'a')"],
 'T10b':['trim','连续任务 2。新增内部多个普通空格合一，保留前一步。',null,"assert.equal(f(' a  b '),'a b')"],
 'T10c':['trim','连续任务 3。新增 null 输入返回空字符串，保留前两步。',null,"assert.equal(f(null),'')"]
};
const runner=`const fs=require('node:fs'),cp=require('node:child_process'),crypto=require('node:crypto');
const [action,...args]=process.argv.slice(2);
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
function log(row){fs.appendFileSync('trace.jsonl',JSON.stringify(row)+'\\n')}
if(action==='read'){for(let file of args){let buf=fs.readFileSync(file);log({action,file,bytes:buf.length,hash:hash(file)});process.stdout.write(buf+'\\n');}}
else if(action==='test'||action==='build'){
 let files=action==='build'?fs.readdirSync('src').map(x=>'src/'+x):args.map(x=>'checks/'+x+'.cjs');
 for(let file of files){let res=cp.spawnSync(process.execPath,action==='build'?['--check',file]:[file],{encoding:'utf8'});let src=action==='build'?file:'src/'+fs.readFileSync(file,'utf8').match(/src\\/([^']+)/)[1]; log({action,file,code:res.status,hash:hash(src),test:hash(file)});console.log(file,res.status,res.stderr.slice(0,210));if(res.status!==0)process.exitCode=1;}
}else throw Error('action')`;
const dir=process.argv[2];fs.mkdirSync(dir);process.chdir(dir);
for(const d of ['src','checks','brief'])fs.mkdirSync(d);
fs.writeFileSync('lab.cjs',runner);
for(const [id,[name,goal,src,check]] of Object.entries(jobs)){
 if(src)fs.writeFileSync('src/'+name+'.cjs','module.exports = '+src+';\n');
 fs.writeFileSync('checks/'+id+'.cjs',"const assert=require('node:assert/strict'),f=require('../src/"+name+".cjs');\n"+check+';\n');
 fs.writeFileSync('brief/'+id+'.txt',goal+'\n');
}
fs.writeFileSync('tasks.txt',Object.entries(jobs).map(([k,[n]])=>k+' src/'+n+'.cjs brief/'+k+'.txt').join('\n'));
execFileSync(process.execPath,['lab.cjs','test','T6','T8']);
fs.renameSync('trace.jsonl','receipts.jsonl');
fs.writeFileSync('receipts.json',JSON.stringify(fs.readFileSync('receipts.jsonl','utf8').trim().split('\n').map(x=>JSON.parse(x)),null,2));
