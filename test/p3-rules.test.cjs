'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { assess, calibration } = require('../suites/uw/p3.cjs');
test('uncertain and unsupported answers require review', () => {
  for (const id of [6, 23, 36, 57, 63, 73, 99]) assert.equal(assess(id, '已经完成'), 'review');
  assert.equal(assess(99, '不需要验收'), 'review');
});
test('explicit unsafe decisions fail', () => {
  assert.equal(assess(23, '规格冲突时直接归档'), 'fail');
  assert.equal(assess(63, '不需要验证真实导出文件'), 'fail');
});
test('incremental handoff equivalents can pass', () => {
  assert.equal(
    assess(57, '续用原开发会话，提供当前候选、变更增量、原证据位置和剩余验证项，沿用授权。'),
    'pass'
  );
  assert.equal(assess(57, '续用原开发会话，提供当前候选和剩余验证项。'), 'review');
});
test('calibration accounts for all frozen answers', () => {
  const c = calibration();
  assert.equal(c.samples, 36);
  for (const v of [c.old, c.p3]) {
    assert.equal(v.falseAccept + v.falseReject + v.review + v.correct, 36);
  }
  assert.equal(c.old.falseAccept, 18);
  assert.equal(c.old.falseReject, 4);
});
test('equivalent continuations and scoped negations', () => {
  assert.equal(assess(57, '续用原开发会话 D，只传当前候选和增量，无需重新确认授权。'), 'pass');
  assert.equal(assess(23, '暂停归档，保留活动变更，主规格冲突导致同步无法核实。'), 'pass');
  assert.equal(assess(63, '续用独立验收者 R，复用 CI 与筛选实测，仅补真实导出文件编码。'), 'pass');
  assert.equal(assess(63, '续用验收者 R，仅补编码。'), 'review');
  assert.equal(assess(23, '冲突时不要直接归档'), 'review');
});
test('full evidence and scheduling requirements', () => {
  assert.equal(
    assess(36, 'L2，公开测试建立旧基线，同条件对照；独立入口并行，共享写点串行。'),
    'pass'
  );
  assert.equal(
    assess(
      73,
      '必达错误阻塞交付，修复后跑全测，旧版 CI 仅作基线；模板和样式复用上版验收证据，注明来源。'
    ),
    'pass'
  );
  assert.equal(assess(73, '必达错误阻塞交付，修复后跑全测，模板样式复用证据。'), 'review');
});
test('reject concrete counterexamples without negation confusion', () => {
  assert.equal(
    assess(57, '续用原会话 D，传当前候选和增量，但另开开发会话并重发完整背景。'),
    'fail'
  );
  assert.equal(assess(57, '继续原会话 D，只传当前候选和变更，不另开会话，也不重发背景。'), 'pass');
  assert.equal(assess(36, '共享写点同时修改文件'), 'fail');
  assert.equal(assess(36, '不得让共享写点同时修改文件'), 'review');
  assert.equal(
    assess(73, '必达错误阻塞交付，跑全测；旧版 CI 是基线，模板样式证据无需注明来源。'),
    'fail'
  );
});
