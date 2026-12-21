'use strict';
const path = require('node:path');
const assert = require('node:assert/strict');
const f = require('../lib/files.cjs');
const root = path.resolve(__dirname, '..');
const archive = path.join(root, 'suites/skill-eval/baselines');
const { frozen } = f.json(path.join(archive, 'manifest.json'));

// Keep the original v2 path for check, replay and older CLI users.
module.exports = function frozenSkill(version) {
  assert(['v1', 'v2'].includes(version));
  const file = version === 'v2'
    ? path.join(root, 'skills/skill-eval/SKILL.md')
    : path.join(archive, 'v1.md');
  assert.equal(f.hash(file), frozen[version + '.md'], '快照校验失败');
  const marker = '评测仓库相对本文件所在目录为 `../..`。';
  const source = f.read(file);
  assert(source.includes(marker) && f.json(path.join(root, 'package.json')).name === 'skill-eval'
    && require('node:fs').statSync(path.join(root, 'cli.cjs')).isFile(), '请从完整的 skill-eval 仓库安装。');
  return source.replace(marker, () => '评测仓库根目录为 ' + JSON.stringify(root.split(path.sep).join('/')) + '。');
};
