const { test } = require('node:test');
const assert = require('node:assert/strict');
const { summarize, gate } = require('../lib/delivery.cjs');
const attempt = (extra = {}) => ({
  id: 'a',
  startMs: 0,
  endMs: 100,
  accepted: true,
  rework: 0,
  known: 2,
  missed: 1,
  sessions: ['p', 'c'],
  usageComplete: true,
  usage: [
    { id: 'u', session: 'p', input: 10, cached: 3, output: 5 },
    { id: 'v', session: 'c', input: 4, cached: 1, output: 2 },
  ],
  ...extra,
});
test('successful delivery deduplicates session usage and reports known misses', () => {
  const a = attempt();
  a.usage.push({ ...a.usage[1] });
  const r = summarize([a]);
  assert.equal(r.deliveryRate, 1);
  assert.equal(r.wallClockMs, 100);
  assert.deepEqual(r.usage, { input: 14, cached: 4, output: 7, complete: true });
  assert.equal(r.tokensPerDelivery, 21);
  assert.equal(r.knownMissRate, 0.5);
});
test('failed attempts and rework remain in cost', () => {
  const r = summarize([
    attempt({ id: 'failed', accepted: false, rework: 1 }),
    attempt({
      id: 'success',
      rework: 1,
      usage: [{ id: 'other', session: 'p2', input: 10, cached: 0, output: 0 }],
      sessions: ['p2'],
    }),
  ]);
  assert.equal(r.deliveryRate, 0.5);
  assert.equal(r.tokensPerDelivery, 31);
  assert.equal(r.rework, 2);
});
test('unfinished and missing coverage do not extrapolate', () => {
  const r = summarize([
    attempt({
      accepted: false,
      endMs: null,
      usageComplete: false,
      sessions: ['p', 'missing'],
      usage: [{ id: 'u', session: 'p', input: 1, cached: 0, output: 2 }],
    }),
  ]);
  assert.equal(r.wallClockMs, null);
  assert.equal(r.tokensPerDelivery, null);
  assert.equal(r.usage.complete, false);
  assert.deepEqual(r.missingSessions, ['missing']);
});
test('duplicates and overlapping aggregates are rejected', () => {
  assert.throws(() => summarize([attempt(), attempt()]));
  assert.throws(() =>
    summarize([
      attempt({
        usage: [
          { id: 'total', session: 'p', input: 10, cached: 0, output: 1, scope: 'aggregate' },
          { id: 'detail', session: 'c', input: 1, cached: 0, output: 1 },
        ],
      }),
    ])
  );
});
test('parallel gate orders blocks, reviews and observations', () => {
  assert.equal(gate({ critical: ['x'] }).status, 'BLOCK');
  assert.equal(gate({ missingRequired: ['x'] }).status, 'BLOCK');
  assert.equal(gate({ unresolved: ['x'] }).status, 'REVIEW');
  assert.equal(gate({ observations: ['x'] }).status, 'PASS');
});

test('cross-attempt sessions and unsafe token values are rejected', () => {
  assert.throws(
    () =>
      summarize([
        attempt(),
        attempt({
          id: 'b',
          usage: [{ id: 'different', session: 'p', input: 1, cached: 0, output: 0 }],
        }),
      ]),
    /session/
  );
  for (const value of [0.5, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(
      () =>
        summarize([
          attempt({ usage: [{ id: 'u', session: 'p', input: value, cached: 0, output: 0 }] }),
        ]),
      /usage/
    );
});
test('gate distinguishes dispositions by priority', () => {
  assert.equal(gate({ critical: ['x'], missingRequired: ['y'] }).disposition, 'REJECT');
  assert.equal(gate({ missingRequired: ['x'], unresolved: ['y'] }).disposition, 'HOLD');
  assert.equal(gate({ unresolved: ['x'] }).disposition, 'REVIEW');
  assert.equal(gate({}).disposition, 'PASS');
});
