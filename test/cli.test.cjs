'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const path = require('node:path'),
  fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const { read, json, save, hash, verifyTree } = require('../lib/files.cjs');
const { release, root } = require('../suites/uw/releases.cjs');
const suite = 'suites/uw/index.cjs';
const example = 'examples/labels/';
function invoke(status, ...args) {
  const p = spawnSync(process.execPath, ['cli.cjs', ...args], {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(p.status, status, p.stderr || p.stdout);
  const out = p.stdout.split(/\r?\n/)[0];
  const result = json(path.join(out, status === 2 ? 'error.json' : 'result.json'));
  assert.equal(result.ok, status === 0);
  return { out, result };
}

test('CLI 正例、反例、导出材料与盲评往返', () => {
  const cases = example + 'cases.json',
    a = example + 'a.json',
    b = example + 'b.json';
  const p = invoke(0, 'prompts', cases);
  assert.doesNotMatch(read(path.join(p.out, 'prompts.json')), /expected|checks|feature|bug/);
  assert.equal(invoke(1, 'eval', cases, a).result.passed, 1);
  assert.equal(invoke(0, 'eval', cases, b).result.passed, 2);
  const { out } = invoke(0, 'pair', cases, a, b);
  const blind = json(path.join(out, 'blind.json'));
  const score = (s) => (s === 'feature' ? 2 : 0);
  const second = blind[1];
  save(
    out,
    'votes.txt',
    '1 2 2 标签正确\n2 ' + score(second.甲) + ' ' + score(second.乙) + ' 按标签评分\n'
  );
  const grade = ['grade', out, path.join(out, 'votes.txt')];
  const result = invoke(0, ...grade).result;
  assert.equal(result.gain, 1);
  assert.equal(result.right.sum, 4);
  fs.appendFileSync(path.join(out, 'key.json'), ' ');
  assert.match(invoke(2, ...grade).result.error, /key 已改变/);
});

test('导出目录相互独立，回退原件保持原样', () => {
  const digests = {};
  for (const v of ['V0', 'V6.1']) {
    const { result } = invoke(0, 'run', suite, 'export', v);
    const { files } = release.versions[v];
    verifyTree(result.folder, files);
    assert.deepEqual(invoke(0, 'run', suite, 'installed', result.folder).result.matched, [v]);
    const skill = path.join(result.folder, 'SKILL.md');
    digests[v] = hash(skill);
    fs.appendFileSync(skill, '\nchanged');
    invoke(1, 'run', suite, 'installed', result.folder);
    verifyTree(path.join(root, v), files);
  }
  assert.notEqual(digests.V0, digests['V6.1']);
  invoke(2, 'run', suite, 'export', '../V0');
});

test('快测复算三轮历史并保留复测分组', () => {
  const { out, result } = invoke(0, 'run', suite, 'quick');
  assert.equal(result.versions, 8);
  assert.equal(result.pairs, 254);
  assert.equal(json(path.join(out, 'prompts.json')).length, 84);
  assert.deepEqual(
    result.rounds.map((x) => [x.initial.left.counts[0], x.initial.right.counts[0]]),
    [
      [52, 49],
      [65, 68],
      [68, 73],
    ]
  );
  const { groups } = json(path.join(out, 'V6-V6.1.json'));
  assert.equal(groups.new12.n, 12);
  assert.equal(groups.repeat20.n, 20);
  assert.equal(groups['78'].n, 78);
  assert.equal(result.externalUnchecked.length, 1);
});
