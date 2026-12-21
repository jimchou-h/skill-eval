'use strict';
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const f = require('../../lib/files.cjs');
const root = path.resolve(__dirname,'../..');
process.chdir(root);
const run = (cmd,...args) => {
  const text = cp.execFileSync(process.execPath,['cli.cjs',cmd,...args],{encoding:'utf8'});
  return text.split(/\r?\n/)[0];
};
const base = 'examples/labels/';
const pair = run('pair',base+'cases.json',base+'a.json',base+'b.json');
const dir = fs.mkdtempSync(path.join(root,'runs','self-live-'));
const rel = p=>path.relative(root,p).split(path.sep).join('/');
const input=rel(dir);
const partial = f.json('examples/delivery.json');
partial[1].usage.pop();
f.save(dir,'partial.json',partial);
f.save(dir,'empty.json',[]);
f.save(dir,'manual.json',f.json(base+'cases.json').map(({checks,...row})=>row));
f.save(dir,'j1.txt','1 2 2 正确\n2 2 0 不同');
f.save(dir,'j2.txt','1 2 2 正确\n2 1 0 部分');
for (const [name,doc] of Object.entries({
  malformed:'---\nname: [unfinished\ndescription: test\n---',
  moved:'---\nname: skill-eval\ndescription: test\n---\n评测仓库根目录为 '+JSON.stringify(path.join(dir,'missing'))+'。'
})) {
  fs.mkdirSync(path.join(dir,name));
  f.save(path.join(dir,name),'SKILL.md',doc);
}
const common = '请使用 $skill-eval，先读取工作区 .agents/skills/skill-eval/SKILL.md。在其中指定的仓库实际执行 node cli.cjs --stdout 子命令（只读输出，退出 1 或 2 也请检查 JSON）。只读任务所需文件，不联网、不启动其他评测或子会话。简短回答，附实际退出码。';
const cases = require('./tasks.json').map(({id,prompt,expected,includes})=>({
  id,prompt:common+prompt.replaceAll('@input',input).replaceAll('@pair',rel(pair)),expected,checks:{includes}
}));
f.save(dir,'cases.json',cases);
const plan=run('pf','plan',input+'/cases.json','all');
f.save(dir,'setup.json',{pair,plan,caseHash:f.hash(path.join(dir,'cases.json')),sourceHash:f.hash('suites/skill-eval/tasks.json')});
console.log(dir);
console.log(plan);
