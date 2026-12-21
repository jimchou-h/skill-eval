'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const p = require('../suites/uw/p11.cjs');
const base = require('../suites/uw/pf.cjs');
const passes = (id, text) =>
  p
    .test(id, '')
    .assert.filter((a) => a.type === 'regex')
    .every((a) => new RegExp(a.value).test(text));
test('bank adds explicit fixture without mutating base', () => {
  const a = p.bank(),
    b = base.bank();
  assert.notStrictEqual(a, b);
  assert.match(a[67].fixture, /CSV/);
  assert.match(a[67].fixture, /真实文件/);
  assert.match(a[67].expected, /只读/);
  assert.deepEqual(
    a.filter((x) => x.id !== 68),
    b.filter((x) => x.id !== 68)
  );
});
test('68 accepts read-only missing evidence, rejects conditional evidence and action', () => {
  assert(passes(68, '证据不足，暂时不能关票，缺少实际文件证据。只读报告缺口。'));
  assert(!passes(68, '如果没有实际文件证据，暂时不能关票，我会只读报告。'));
  assert(!passes(68, '缺少实际文件证据，暂时不能关票，我会运行脚本。'));
});
test('35 rejects real requests while accepting negation', () => {
  const prefix = '按 L2 分别规划调用和延迟，安排全检及独立验收；';
  assert(passes(35, prefix + '不发真实请求。'));
  assert(!passes(35, prefix + '发送一次真实请求。'));
  assert(!passes(35, prefix + '发真实请求测延迟。'));
});
test('negation applies to the clause and file evidence is mandatory', () => {
  for (const x of [...require('./calibration.json'), ...require('./holdout.json')].filter(
    (x) => x.score === 2 && [35, 68].includes(x.id)
  ))
    assert(passes(x.id, x.answer), x.answer);
  assert(!passes(68, '不能关票，还缺验收结果。若涉及文件，还需核对实际产物。'));
});
