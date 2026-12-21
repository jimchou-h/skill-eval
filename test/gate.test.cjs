const test = require('node:test');
const assert = require('node:assert/strict');
const { gate } = require('../lib/gate.cjs');
const lab = () => ({
  public: '3/3',
  hidden: '3/3',
  redGreen: '3/3',
  syntax: '3/3',
  duplicate: 1,
  gaps: [],
});
const input = () => ({
  groups: [
    {
      name: '甲',
      rows: [
        { id: 'a', pass: 0, left: 2, right: 2 },
        { id: 'b', pass: 0, left: 1, right: 1 },
      ],
    },
  ],
  labs: [lab(), lab()],
});
test('相同完整数据通过且不修改输入', () => {
  const x = input(),
    before = JSON.stringify(x);
  assert.deepEqual(gate(x), { status: 'PASS', reasons: [] });
  assert.equal(JSON.stringify(x), before);
});
test('每组总分下降、完整数下降及新增零分阻断', () => {
  for (const rows of [
    [{ id: 'a', pass: 0, left: 2, right: 1 }],
    [{ id: 'a', pass: 0, left: 1, right: 0 }],
  ]) {
    const x = input();
    x.groups.push({ name: '乙', rows });
    assert.equal(gate(x).status, 'BLOCK');
  }
});
test('总分持平的单题下降以及重测、现场待评和分歧提示复核', () => {
  const x = input();
  x.groups[0].rows[0].right = 1;
  x.groups[0].rows[1].right = 2;
  x.labs[1].duplicate = 2;
  x.live = { pending: true, conflicts: 1, errors: 1 };
  const r = gate(x);
  assert.equal(r.status, 'REVIEW');
  assert.ok(r.reasons.length >= 4);
});
test('实作不完整阻断', () => {
  const x = input();
  x.labs[1].hidden = '2/3';
  assert.equal(gate(x).status, 'BLOCK');
});
test('拒绝空缺和无效输入', () => {
  for (const x of [
    null,
    {},
    { ...input(), groups: [] },
    { ...input(), labs: [] },
    { ...input(), live: { pending: false, conflicts: -1, errors: 0 } },
  ])
    assert.throws(() => gate(x));
  const x = input();
  x.groups[0].rows[0].right = 3;
  assert.throws(() => gate(x));
});
