const { test } = require('node:test');
const assert = require('node:assert/strict');
const { compare } = require('../lib/agreement.cjs');

test('computes pooled and per-round confusion metrics and pairwise agreement', () => {
  const rows = [
    { round: 1, id: 1, score: 2, p0: true, p1: false },
    { round: 1, id: 2, score: 0, p0: true, p1: false },
    { round: 2, id: 1, score: 1, p0: true, p1: true },
    { round: 2, id: 2, score: 2, p0: false, p1: false },
    { round: 3, id: 1, score: 2, p0: false, p1: true },
    { round: 3, id: 2, score: 0, p0: false, p1: false },
  ];
  const result = compare(rows);
  assert.deepEqual(result.overall.p0, {
    tp: 1,
    tn: 1,
    fp: 2,
    fn: 2,
    accuracy: 2 / 6,
    precision: 1 / 3,
    recall: 1 / 3,
    f1: 1 / 3,
    specificity: 1 / 3,
    balancedAccuracy: 1 / 3,
  });
  assert.deepEqual(result.rounds[0].p1, {
    tp: 0,
    tn: 1,
    fp: 0,
    fn: 1,
    accuracy: 0.5,
    precision: null,
    recall: 0,
    f1: 0,
    specificity: 1,
    balancedAccuracy: 0.5,
  });
  assert.deepEqual(result.agreement, { p0: 2 / 6, p1: 4 / 6, semantic: 2 / 6 });
});

test('undefined ratios are null', () => {
  const result = compare([
    { round: 1, id: 1, score: 0, p0: false, p1: false },
    { round: 2, id: 1, score: 0, p0: false, p1: false },
  ]);
  assert.equal(result.overall.p0.precision, null);
  assert.equal(result.overall.p0.recall, null);
  assert.equal(result.overall.p0.f1, null);
  assert.equal(result.overall.p0.balancedAccuracy, null);
});

test('rejects malformed, missing and duplicate rows', () => {
  const a = { round: 1, id: 1, score: 2, p0: true, p1: false };
  const b = { ...a, round: 2 };
  for (const rows of [
    null,
    [],
    [a],
    [a, b, b],
    [a, b, { ...a, id: 2 }],
    [a, { ...b, score: 3 }],
    [a, { ...b, p0: 1 }],
    [a, { ...b, id: 0 }],
    [a, { ...b, round: 1.5 }],
  ]) {
    assert.throws(() => compare(rows));
  }
});
