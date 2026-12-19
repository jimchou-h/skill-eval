const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, prompts, pair, grade, summarize } = require('../lib/cases.cjs');
const { check, verifyTree } = require('../lib/files.cjs');
const path = require('node:path');
const cases = [
  {
    id: 'topic',
    prompt: '主题？',
    expected: '内部判据',
    checks: { includes: ['甲'], excludes: ['乙'] },
  },
  { id: 'count', prompt: '数量？', expected: '两件', checks: { equals: '2' } },
];
const a = [
  { id: 'count', answer: '2' },
  { id: 'topic', answer: '甲' },
];
const b = [
  { id: 'topic', answer: '乙' },
  { id: 'count', answer: '3' },
];

test('允许乱序，拒绝缺答、重号、多余答卷和无断言静默通过', () => {
  assert.equal(evaluate(cases, a).passed, 2);
  assert.equal(evaluate(cases, b).passed, 0);
  for (const invalid of [[], a.slice(1), a.concat(a), a.concat({ id: 'x', answer: 'z' })])
    assert.throws(() => evaluate(cases, invalid));
  for (const checks of [undefined, {}, { includes: [] }, { equal: 'x' }, { includes: [''] }])
    assert.throws(() => evaluate([{ ...cases[0], checks }], a.slice(1)));
  assert.throws(() => prompts([]));
  assert.throws(() => prompts([...cases, cases[0]]));
});

test('题面隔离、甲乙换位、按原始轮次还原，拒绝重复评分', () => {
  assert.doesNotMatch(JSON.stringify(prompts(cases)), /expected|checks|内部判据/);
  const { blind, key } = pair(cases, a, b, () => 1);
  assert.deepEqual(Object.keys(blind[0]).sort(), ['n', 'prompt', 'expected', '甲', '乙'].sort());
  assert.equal(blind[0].甲, '乙');
  const lines = ['2 1 2 多', '1 0 2 少'];
  const rows = grade(key, lines);
  assert.deepEqual(
    rows.map((x) => [x.left, x.right]),
    [
      [2, 0],
      [2, 1],
    ]
  );
  assert.equal(summarize(rows).loss, 2);
  for (const bad of [
    lines.slice(1),
    lines.concat(lines),
    ['1 3 0 x', '2 0 0 x'],
    ['1 0 0 x', '3 0 0 x'],
  ])
    assert.throws(() => grade(key, bad));
  assert.throws(() => grade([{ ...key[0], first: 5 }, key[1]], lines));
});

test('校验文件集合、字节及链接', () => {
  const dir = path.join(__dirname, '../examples/labels/skill');
  const { files, links } = check(dir);
  assert.equal(links, 1);
  verifyTree(dir, files);
  assert.throws(() => verifyTree(dir, { ...files, 'SKILL.md': 'bad' }));
  assert.throws(() => verifyTree(dir, { 'SKILL.md': files['SKILL.md'] }));
  assert.throws(() => verifyTree(dir, { ...files, extra: 'bad' }));
});
