'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pathFor, aggregate } = require('../suites/uw/paired62.cjs');
const f = require('../lib/files.cjs');
test('candidate documents are smaller and separate from frozen snapshots', () => {
  const check = (v) => f.check(pathFor(v));
  const a = check('V6.1'),
    b = check('V6.2');
  assert(b.bytes < a.bytes);
  assert.deepEqual(Object.keys(a.files), Object.keys(b.files));
  assert.equal(a.files['test-prompts.json'], b.files['test-prompts.json']);
  assert.throws(() => pathFor('../V6'));
});
test('full and two short executions count repeats and missing proof, never omit a run', () => {
  const lab = {
    row: {
      public: '1/1',
      hidden: '1/1',
      redGreen: '1/1',
      build: '1/1',
      duplicate: 3,
      reads: 1,
      tests: 1,
      bytes: 1,
      handoff: 1,
      protected: true,
      probeStatus: 1,
      buildCalls: 1,
    },
    gaps: [],
  };
  const labs = ['N', 'N2', 'N2'].map((run) => ({ ...lab, row: { ...lab.row, run } }));
  const x = aggregate('V6.2', labs);
  assert.equal(x.duplicate, 9);
  assert.equal(x.syntax, '3/3');
  assert.throws(() => aggregate('V6.2', labs.slice(1)));
});
test('locked comparison covers all questions and rejects mixed versions', () => {
  const pair = require('../suites/uw/paired62.cjs');
  const data = structuredClone(require('../suites/uw/comparison62.json'));
  pair.checkArchive();
  assert.equal(pair.validate(data).blind.length, 84);
  data.sides.reverse();
  assert.throws(() => pair.validate(data), /配对版本/);
});
