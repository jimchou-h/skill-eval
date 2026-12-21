'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const dir = path.resolve(home, 'skills', 'skill-eval');
const target = path.join(dir, 'SKILL.md');
const body = require('./frozen-skill.cjs')('v2');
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
