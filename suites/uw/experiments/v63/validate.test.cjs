const { test } = require('node:test');
const assert = require('node:assert/strict');
const p = require('node:path'),
  fs = require('node:fs');
const { tree } = require('../../../../lib/files.cjs');
const { isolatedSkill } = require('../../../../lib/pf-runner.cjs');
const base = p.resolve(__dirname, '../supervisor/baseline/unified-dev-workflow');
const target = p.resolve(__dirname, 'candidate/unified-dev-workflow');
const text = (file, dir = target) =>
  fs.readFileSync(p.join(dir, file), 'utf8').replaceAll('\r\n', '\n');
const entry = text('SKILL.md');
const cb = text('references/codebuddy-dispatch.md');
const cx = text('references/codex-dispatch.md');
const { gaps, evaluate } = require('./gate.cjs');
test('offline green cannot rescue an interrupted launch or missing independent checks', () => {
  const row = {
    loaded: true,
    passed: true,
    checks: 5,
    passedChecks: 5,
    originalBlock: true,
    finalGreen: true,
    replay: 'green',
    implementationRoles: ['reviewer', 'adversary'],
  };
  assert.deepEqual(gaps(row), []);
  assert.deepEqual(gaps({ ...row, finalGreen: false, implementationRoles: [] }), [
    'no-live-green',
    'spec-review',
    'adversarial-review',
  ]);
  assert.deepEqual(gaps({ ...row, implementationRoles: ['adversary', 'reviewer'] }), [
    'review-order',
  ]);
  assert(!evaluate([row]).candidateEligible);
});
test('V6.3 scope and frozen 66 prompts', () => {
  const a = tree(base),
    b = tree(target);
  assert.deepEqual(
    [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort(),
    [
      'SKILL.md',
      'references/codebuddy-dispatch.md',
      'references/codex-dispatch.md',
      'references/task-progress.md',
    ]
  );
  assert.equal(JSON.parse(text('test-prompts.json')).length, 66);
  const sections = (x) => x.split(/## 3\. L2 \/ L3 按需读取|1\. \*\*规划\*\*/);
  const [head, _, tail] = sections(entry),
    old = sections(text('SKILL.md', base));
  assert.equal(head, old[0]);
  assert.equal(tail, old[2]);
});
test('both adapters ship but entry selects only one on dispatch', () => {
  assert.match(entry, /首次实际派工只读当前宿主/);
  assert.match(entry, /其他或不明宿主沿用默认能力/);
  const files = isolatedSkill(target).files.map((f) => f.split(p.sep).join('/'));
  for (const host of ['codex', 'codebuddy']) {
    const file = 'references/' + host + '-dispatch.md';
    assert(files.includes(file) && entry.includes('(' + file + ')'));
  }
  assert(!/codex-dispatch|gpt-|spawn_agent|fork_turns/.test(cb));
  assert(!/codebuddy-dispatch/.test(cx));
});
test('model instructions preserve user choice and fallback boundary', () => {
  assert.match(cb, /不擅自替换/);
  assert.match(cb, /实际返回/);
  assert.match(cx, /不能自行切换主模型/);
  assert.match(cx, /fork_turns="none"/);
  assert.match(entry, /不能委派时自行执行并列独立验收缺口/);
});
test('pending, interrupted review and stale evidence remain open', () => {
  const recovery = text('references/task-progress.md');
  for (const s of ['仍在运行不算红测或通过', '保留强制检查和独立验收', '同候选、同条件'])
    assert(entry.includes(s));
  for (const s of ['避免重复启动', '依次补齐未验项', '保持未完成', '无法确认'])
    assert(recovery.includes(s));
  assert.match(cb, /循环保护/);
  assert.match(cx, /等待超时先确认/);
});
