'use strict';
const fs = require('node:fs'),
  p = require('node:path'),
  cp = require('node:child_process'),
  assert = require('node:assert/strict');
const tasks = require('./tasks.json'),
  reference = require('./reference.cjs');
const mutations = [
  [
    ['关闭工单', '关闭'],
    ['owner', 'guest'],
    ['cancel:', 'other:'],
  ],
  [
    ['i+2', 'i+1'],
    ['x.email?.trim()', 'x.email'],
    ["reason:'缺邮箱'", "reason:'无效'"],
  ],
  [
    ['??', '||'],
    ['待付', '未知'],
    ["join('|')", "join(',')"],
  ],
  [
    ['>=', '>'],
    ["'DENIED'", 'old.id'],
    ["'CONFLICT'", 'old.id'],
  ],
  [
    ['!!u.id', 'true', 'policy.cjs'],
    [':null', ':{}', 'export.cjs'],
    ['+o.total', '+(o.total||1)', 'view.cjs'],
  ],
];
function variants(i) {
  const correct = reference[i];
  return [
    correct,
    ...mutations[i].map(([from, to, file = 'solution.cjs']) => {
      assert(correct[file].includes(from));
      return { ...correct, [file]: correct[file].replace(from, to) };
    }),
  ];
}
function check(dir, source) {
  for (const [f, s] of Object.entries(source)) fs.writeFileSync(p.join(dir, f), s);
  const r = cp.spawnSync(process.execPath, ['--permission', '--allow-fs-read=' + dir, 'test.cjs'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 6000,
    windowsHide: true,
    env: { SystemRoot: process.env.SystemRoot || '' },
  });
  return r.status === 0
    ? 'green'
    : /AssertionError|ERR_ASSERTION|TypeError: Cannot read properties of undefined/.test(r.stderr)
    ? 'caught'
    : 'unknown';
}
if (require.main === module) {
  const pairs = JSON.parse(fs.readFileSync(p.join(process.argv[2], 'pairs.json'), 'utf8'));
  const root = fs.mkdtempSync(p.join(p.resolve(process.argv[2]), 'mutations-'));
  const result = [];
  for (const pair of pairs)
    for (const group of ['baseline', 'candidate']) {
      const i = tasks.findIndex((t) => t.id === pair.id);
      assert(i >= 0);
      const m = pair[group],
        src = p.join(m.dir, 'case-' + m.caseIndex, 'workspace', 'test.cjs');
      const dir = p.join(root, (pair.round ? 'r' + pair.round + '-' : '') + pair.id + '-' + group);
      fs.mkdirSync(dir);
      fs.copyFileSync(src, p.join(dir, 'test.cjs'));
      const [control, ...outcomes] = variants(i).map((v) => check(dir, v));
      result.push({
        id: pair.id,
        round: pair.round,
        group,
        control,
        outcomes,
        caught: control === 'green' ? outcomes.filter((x) => x === 'caught').length : null,
      });
    }
  fs.writeFileSync(p.join(root, 'results.json'), JSON.stringify(result, null, 2));
  console.log(root);
  console.table(
    result.map(({ round, id, group, control, outcomes, caught }) => ({
      round,
      id,
      group,
      control,
      results: outcomes.join(','),
      caught,
    }))
  );
}
module.exports = { variants };
