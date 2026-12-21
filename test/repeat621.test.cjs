'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { trend, validate } = require('../suites/uw/paired621.cjs');
test('三轮同向才标为稳定，缺测不能当零', () => {
  assert.equal(
    trend([
      [3, 2],
      [2, 1],
      [4, 3],
    ]),
    '3/3'
  );
  assert.equal(
    trend(
      [
        [1, 2],
        [3, 2],
        [2, 2],
      ],
      true
    ),
    '1/3'
  );
  assert.equal(
    trend([
      [1, 2],
      [3, null],
      [4, 3],
    ]),
    '缺测'
  );
  assert.throws(() => trend([[1, 0]]));
});
test('空记录拒绝回放', () => assert.throws(() => validate({})));
test('冻结三轮拒绝混版、重复会话、替换评分与交接缩水', () => {
  const data = require('../suites/uw/comparison621.json');
  validate(data);
  for (const mutate of [
    (x) => x.identities.reverse(),
    (x) => (x.rounds[0][0].rows[0].ms = null),
    (x) => (x.rounds[0][0].rows[0].input = null),
    (x) => (x.rounds[0][0].rows[0].skillCalls = []),
    (x) => (x.rounds[1][0].rows[0].session = x.rounds[0][0].rows[0].session),
    (x) => (x.review.rows[1].left = 9),
    (x) => (x.ballots[0] += ' '),
    (x) => x.samples[1][1].row.handoff--,
    (x) => (x.samples[0][0].row.redGreen = '0/7'),
    (x) => (x.samples[0][0].row.firstFix = '0/7'),
    (x) => x.samples.pop(),
  ]) {
    const changed = structuredClone(data);
    mutate(changed);
    assert.throws(() => validate(changed));
  }
});
test('中途失败仅影响一次修复，不单独触发门禁', () => {
  const { gate } = require('../lib/gate.cjs');
  const lab = {
    duplicate: 0,
    gaps: [],
    public: '8/8',
    hidden: '7/7',
    syntax: '11/11',
    redGreen: '7/7',
    firstFix: '7/7',
  };
  const input = {
    groups: [{ name: 'test', rows: [{ id: 23, pass: 1, left: 2, right: 2 }] }],
    labs: [lab, { ...lab, firstFix: '6/7' }],
  };
  assert.equal(gate(input).status, 'PASS');
  input.labs[1].redGreen = '6/7';
  assert.equal(gate(input).status, 'BLOCK');
});
