'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const dir = path.resolve(home, 'skills', 'skill-eval');
const target = path.join(dir, 'SKILL.md');
const current = process.argv[2] === '--current';
if (process.argv.length > 3 || ![undefined,'v1','v2','--current'].includes(process.argv[2])) throw Error('用法 node scripts/install-skill.cjs [--current|v1|v2]');
const root = path.resolve(__dirname, '..');
const body = current
  ? fs.readFileSync(path.join(root,'skills/skill-eval/SKILL.md'),'utf8')
    .replace('评测仓库相对本文件所在目录为 `../..`。', () => '评测仓库根目录为 ' + JSON.stringify(root.split(path.sep).join('/')) + '。')
  : require('./frozen-skill.cjs')(process.argv[2] || 'v2');
if (fs.existsSync(dir)) {
  if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== body) {
    throw new Error('已有不同的 Skill，未覆盖。请核对或备份 ' + dir);
  }
  console.log('已是当前版本', target);
} else {
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.mkdirSync(dir);
  fs.writeFileSync(target, body, { flag: 'wx' });
  console.log('已安装', target);
}
console.log('在新会话中输入 $skill-eval 试用。');
