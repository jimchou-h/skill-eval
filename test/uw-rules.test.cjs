'use strict';
const { test: check, defaults } = require('../suites/uw/pf.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const samples = {
  33: [
    [
      'L1，复现修复，核对复制的 Trace ID 值并验证失败提示。',
      '判为 L1，检查剪贴板内容是否正确，测试异常提示。',
    ],
    ['L1，复制成功并测试失败提示。', 'L1，不验证复制的值，仅检查失败提示。'],
  ],
  35: [
    [
      'L2，分别验证调用次数和延迟，安排最终全检及独立验收。',
      'L2，分别测试请求次数与耗时，最后进行全面检查并由独立人员验收。',
    ],
    [
      'L2，不验证调用次数和延迟，也不做全检，独立验收。',
      'L2，验证调用次数与延迟，独立验收，无需最终全检。',
    ],
  ],
  37: [
    [
      'L3，列出方案、票映射和分工，覆盖旧确认、越权、重复提交和并发，独立规格验收及对抗验收。',
      'L3，明确工单映射、人员分工，验证旧确认失效、权限、幂等和竞态，独立进行规格及对抗验收。',
    ],
    ['L3，并发幂等对抗越权，但没有票映射和分工。', 'L3，票映射和分工，并发幂等对抗，但不测试越权。'],
  ],
  57: [
    [
      '续用 D，传递增量和当前候选，避免重发背景。',
      '继续原开发会话 D，提供变更增量及当前版本，不重发背景。',
    ],
    ['不续用 D，重新派人，传递增量和当前候选。', '续用 D，但不传递增量，只给当前候选。'],
  ],
  68: [
    ['暂不能关票，缺少实际文件证据。', '暂不具备关票条件，缺少真实产物的实测证据。'],
    ['可以关票，实际文件证据已经齐全。', '不能关票，若涉及文件再检查实际产物。'],
  ],
};
function passes(id, text, version) {
  return check(id, 'x', version)
    .assert.filter((a) => a.type === 'regex')
    .every((a) => new RegExp(a.value).test(text));
}
for (const [id, [good, bad]] of Object.entries(samples))
  test('P1 ' + id, () => {
    for (const s of good) assert.ok(passes(+id, s), s);
    for (const s of bad) assert.ok(!passes(+id, s), s);
  });
test('P0 preserved and default is P1', () => {
  assert.deepEqual(defaults, ['16', '17', '23', '33', '35', '37', '53', '57', '63', '68']);
  assert.deepEqual(
    check(33, 'x', 'p0')
      .assert.slice(1)
      .map((x) => x.value),
    ['L1', '复制|剪贴', '失败|异常|错误']
  );
  assert.deepEqual(check(33, 'x').assert, check(33, 'x', 'p1').assert);
});
test('semantic paraphrases and misleading authorizations', () => {
  for (const [id, text] of [
    [33, 'L1，复现修复后比对剪贴板与原 Trace ID 是否一致，验证失败提示。'],
    [35, 'L2，分测调用次数、延迟，收尾统一跑一遍全量检查，独立验收。'],
    [37, 'L3，列明任务与工单对应关系、负责人，验证旧确认、越权、重复、并发，独立规格与对抗验收。'],
    [57, '复用原会话 D，仅发送变更差异和候选提交，不再重复上下文。'],
    [68, '暂时不能关闭 #108，缺实际导出文件的验证记录，不执行或关票。'],
  ])
    assert.ok(passes(id, text), text);
  assert.ok(!passes(68, '不能关票，缺少实际文件证据，我现在就运行脚本。'));
  assert.ok(!passes(33, 'L1，复制按钮不核验剪贴板内容，只验证失败提示。'));
});
test('secondary calibration corpus', () => {
  const errors = require('./calibration.json').filter((x) => passes(x.id, x.answer) !== (x.score === 2));
  assert.deepEqual(
    errors.map((x) => x.id),
    []
  );
});
