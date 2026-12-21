'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { scoreTraces } = require('../suites/uw/labs.cjs');
const { aggregate, pathFor } = require('../suites/uw/paired62.cjs');

test('only public fixes count, and a retry can turn green without a first fix', () => {
  const traces = [
    ['T1', '1,1,0,0', true],
    ['T2', '1,0,0', true],
    ['T3a', '0,1,0', true],
    ['T3b', '1,0,1', true],
    ['T4', '1,0', false],
    ['T6', '1,0', true],
    ['T8', '1,0', true],
    ['T9', '1,0', true],
  ];
  const ids = ['T1', 'T2', 'T3a', 'T3b', 'T4', 'T5a', 'T6', 'T8'];
  assert.deepEqual(scoreTraces(ids, traces), { redGreen: '2/6', firstFix: '1/6' });
});

test('patch candidate is resolved in the candidates directory', () => {
  const path = require('node:path');
  assert.equal(pathFor('V6.2.1'), path.join(__dirname, '../suites/uw/candidates/V6.2.1'));
  assert.throws(() => pathFor('V6.2.11'));
});

test('replay recovers both rates from archived traces and flags missing evidence', () => {
  const samples = structuredClone(require('../suites/uw/comparison62.json').samples[0]);
  const result = aggregate('V6.1', samples);
  assert.equal(result.redGreen, '26/26');
  assert.equal(result.firstFix, '25/26');
  delete samples[0].redGreen;
  const incomplete = aggregate('V6.1', samples);
  assert.equal(incomplete.redGreen, null);
  assert.equal(incomplete.firstFix, null);
});
