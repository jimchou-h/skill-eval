const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  p = require('node:path'),
  os = require('node:os');
const { swap, release, original, name, stageFiles } = require('../suites/uw/v63.cjs');
const { tree, verifyTree, check } = require('../lib/files.cjs');
const { isolatedSkill } = require('../lib/pf-runner.cjs');
const read = (f, dir = release) => fs.readFileSync(p.join(dir, f), 'utf8').replaceAll('\r\n', '\n');
const entry = read('SKILL.md'),
  cx = read('references/codex-dispatch.md'),
  cb = read('references/codebuddy-dispatch.md');
test('only routing, waiting and recovery scope changed; 66 prompt fixtures frozen', () => {
  const a = tree(original),
    b = tree(release);
  assert.deepEqual(
    [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]).sort(),
    [
      'SKILL.md',
      'references/codebuddy-dispatch.md',
      'references/codex-dispatch.md',
      'references/task-progress.md',
    ]
  );
  assert.equal(JSON.parse(read('test-prompts.json')).length, 66);
  const key = (x) => x.replace(' · V6.3', '').split(/## 3\. L2 \/ L3 按需读取|1\. \*\*规划\*\*/);
  const old = key(read('SKILL.md', original)),
    now = key(entry);
  assert.equal(now.length, 3);
  assert.equal(old[0], now[0]);
  assert.equal(old[2], now[2]);
  assert.equal(check(release).links, 36);
});
test('host selection, executable model IDs and role priorities', () => {
  assert(entry.includes('首次实际派工只读当前宿主'));
  const files = isolatedSkill(release).files.map((f) => f.split(p.sep).join('/'));
  for (const host of ['codex', 'codebuddy'])
    assert(files.includes('references/' + host + '-dispatch.md'));
  const role = (s, topic) => s.split('\n').find((l) => l.startsWith('|') && l.includes(topic));
  for (const [topic, id, level] of [
    ['常规功能', '6.1-terra', 'high'],
    ['独立执行测试', '6.1-terra', 'medium'],
    ['独立规格验收', '6.1-terra', 'high'],
    ['L3 独立对抗验收', '6.2-sol', 'high'],
    ['复杂实现', '6.2-sol', 'high'],
    ['机械文档', '6-luna', 'medium'],
    ['升级', '6.3-astra', 'high'],
  ]) {
    const line = role(cx, topic);
    assert(line.includes('gpt-' + id) && line.includes(level), topic);
  }
  for (const topic of ['常规开发', '测试与构建', '独立规格验收', '简单文档'])
    assert(role(cb, topic).includes('hy4flash'));
  for (const topic of ['复杂开发', 'L3 独立对抗验收'])
    assert(role(cb, topic).includes('minimax-m4'));
  assert(role(cb, '升级').includes('kimi-k3.1-pro'));
  assert(!/gpt-|spawn_agent/.test(cb) && !/minimax|kimi-k/.test(cx));
});
test('no polling recipes, no auto-upgrade, retain evidence and recovery', () => {
  assert(!/轮询|循环保护|查询间隔|等待间隔/.test(entry + cx + cb));
  for (const s of [
    '原生完成通知或等待机制',
    '仍在运行不算红测或通过',
    '先复盘设计',
    '不能选模型时用宿主默认子 Agent',
    '不擅自替换',
    '保留强制检查和独立验收',
  ])
    assert(entry.includes(s));
  assert.match(read('references/task-progress.md'), /依次补齐未验项.*保持未完成/);
  assert.match(cb, /主会话补测不能替代独立验收/);
});
const rule = 'Supervisor 优先依据子 Agent 的交付证据进行裁决，证据充分时避免重复阅读全文、重做实现分析或重新执行相同验证。';
test('Supervisor reuses evidence without skipping mandatory checks', () => {
  assert.equal(entry.split(rule).length, 2);
  assert(entry.includes(rule + '仅对缺证、冲突、变更或高风险疑点定向追查。保留强制检查和独立验收。'));
});
test('upgrade and rollback preserve both versions and reject drift', (t) => {
  const root = fs.mkdtempSync(p.join(fs.realpathSync.native(os.tmpdir()), 'uw63-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const live = p.join(root, 'skills', name);
  stageFiles(original, live, tree(original));
  fs.mkdirSync(p.join(root, 'backups', name), { recursive: true });
  fs.mkdirSync(p.join(root, 'skills/browser-acceptance'));
  fs.writeFileSync(p.join(root, 'skills/browser-acceptance/SKILL.md'), '# browser-acceptance');
  const update = swap(root, 'install');
  verifyTree(live, tree(release));
  verifyTree(p.join(update.archive, name), tree(original));
  assert.throws(() => swap(root, 'install'));
  const revert = swap(root, 'rollback', p.basename(update.archive));
  verifyTree(live, tree(original));
  verifyTree(p.join(revert.archive, name), tree(release));
  const first = swap(root, 'install');
  const file = p.join(live, 'SKILL.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(rule, ''));
  const initial = tree(live);
  const patch = swap(root, 'install');
  verifyTree(live, tree(release));
  swap(root, 'rollback', p.basename(patch.archive));
  verifyTree(live, initial);
  swap(root, 'rollback', p.basename(first.archive));
  verifyTree(live, tree(original));
  fs.appendFileSync(p.join(live, 'SKILL.md'), 'local change');
  assert.throws(() => swap(root, 'install'));
  assert(read('SKILL.md', live).endsWith('local change'));
});
