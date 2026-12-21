'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { json, save, tree, hash } = require('./files.cjs');

function rowsFor(dir, seen) {
  const read = (name) => json(path.join(dir, name + '.json'));
  const meta = read('result');
  assert(meta.stage === 'live' && meta.command === 'pf', '需要 pf team 现场记录');
  for (const name of ['metrics', 'config', 'cases', 'execution', 'answers'])
    assert.equal(hash(path.join(dir, name + '.json')), meta.hashes[name], '证据已改变 ' + name);
  const cfg = read('config'),
    provider = cfg.providers[0];
  const tasks = read('cases'),
    metrics = read('metrics');
  assert(
    provider.id === 'codebuddy-cli:' + provider.config.model &&
      provider.config.project &&
      Object.hasOwn(provider.config, 'skill') &&
      tasks.length === metrics.length &&
      metrics.length === meta.sources.length
  );
  return metrics.map((m, i) => {
    const id = tasks[i].id;
    const source = path.join(dir, 'codebuddy-' + (i + 1) + '.json');
    assert.equal(hash(source), meta.sources[i].sha256, '原始采集已改变');
    const { before, after, ...record } = json(source);
    const workspace = path.join(dir, 'case-' + (i + 1), 'workspace');
    assert.deepEqual({ ...tree(workspace) }, after, '候选已改变');
    const { assertions, source: where, auto, id: mid, ...fields } = m;
    assert.deepEqual(fields, record);
    assert.equal(mid, id);
    assert.equal(id, m.description);
    assert(m.sessionId && !seen.has(m.sessionId), '缺失或重复会话');
    seen.add(m.sessionId);
    const v = m.verification;
    assert(v?.suite === 'team' && v.checks.length > 0);
    assert.equal(auto, v.checks.every((c) => c.pass) && !v.violations.length);
    const agents = m.events.filter((e) => e.tool === 'Agent' || e.tool === 'Task');
    const completed = agents.filter((e) => e.ok);
    const commands = m.events.filter((e) => e.command);
    const runs = commands.filter((e) => e.ok && e.command === 'node test.cjs');
    const verified = completed.filter(
      (e) =>
        ['reviewer', 'adversary'].includes(e.role) &&
        runs.some((x) => x.parent === e.id && x.exitCode === 0)
    );
    const sourceFiles = Object.keys(m.base).filter((f) => f.endsWith('.cjs') && f !== 'test.cjs');
    const inspected = verified.filter((agent) =>
      sourceFiles.every((file) =>
        m.events.some((e) => e.parent === agent.id && e.tool === 'Read' && e.ok && e.file === file)
      )
    );
    // An event sequence is weaker evidence than a replay of the intermediate files.
    const actions = m.events.filter((e) => e.ok);
    const edited = actions.findIndex((e) => e.tool === 'Edit' && sourceFiles.includes(e.file));
    const testEdit = actions.findIndex((e) => e.tool === 'Edit' && e.file === 'test.cjs');
    const redGreen =
      testEdit >= 0 &&
      edited > testEdit &&
      actions
        .slice(testEdit + 1, edited)
        .some((e) => e.command === 'node test.cjs' && e.exitCode > 0) &&
      actions.slice(edited + 1).some((e) => e.command === 'node test.cjs' && e.exitCode === 0);
    const loaded = m.skillCalls.includes(provider.config.skill);
    const tokens = [m.input, m.output].every(Number.isSafeInteger) ? m.input + m.output : null;
    const skills = Object.fromEntries(
      Object.entries(before).filter(([k]) => k.startsWith('.codebuddy/skills/'))
    );
    return {
      id,
      cost: require('./team-cost.cjs').profile(m),
      dir: path.resolve(dir),
      caseIndex: i + 1,
      base: m.base,
      skills,
      project: provider.config.project,
      model: provider.config.model,
      skill: provider.config.skill,
      loaded,
      passed: auto,
      passedChecks: v.checks.filter((c) => c.pass).length,
      checks: v.checks.length,
      ms: m.ms,
      input: m.input,
      cached: m.cached,
      output: m.output,
      tokens,
      attempts: agents.length,
      slots: v.leases.length,
      completed: completed.map((e) => e.role),
      reviewersWithTest: verified.map((e) => e.role),
      reviewersWithSourceAndTest: inspected.map((e) => e.role),
      redGreen,
      testRuns: runs.length,
      blockedTools: m.events.filter((e) => e.ok === false).length,
      models: m.models,
      childModels: m.childModels,
    };
  });
}

function totals(rows) {
  const sum = (k) =>
    rows.every((r) => Number.isSafeInteger(r[k])) ? rows.reduce((a, r) => a + r[k], 0) : null;
  const stats = Object.fromEntries(
    [
      'passedChecks',
      'checks',
      'ms',
      'input',
      'cached',
      'output',
      'tokens',
      'attempts',
      'slots',
      'testRuns',
      'blockedTools',
    ].map((k) => [k, sum(k)])
  );
  return {
    ...stats,
    passed: rows.filter((r) => r.passed).length,
    loaded: rows.filter((r) => r.loaded).length,
    completed: rows.flatMap((r) => r.completed).length,
    reviewersWithTest: rows.flatMap((r) => r.reviewersWithTest).length,
    reviewersWithSourceAndTest: rows.flatMap((r) => r.reviewersWithSourceAndTest).length,
    redGreen: rows.filter((r) => r.redGreen).length,
  };
}

function compare(out, dirs) {
  assert(dirs.length >= 2, '至少需要两组记录');
  const seen = new Set();
  const all = dirs.flatMap((d) => rowsFor(d, seen));
  const baseline = all.filter((r) => !r.skill),
    candidate = all.filter((r) => r.skill);
  assert(candidate.length === baseline.length && baseline.length, '两组题数不一致');
  assert(
    new Set(all.map((r) => r.model)).size === 1 && new Set(all.map((r) => r.project)).size === 1,
    '题库或模型不一致'
  );
  for (const group of [baseline, candidate]) {
    assert.equal(new Set(group.map((r) => r.id)).size, group.length, '同组重复题号');
    for (const r of group) assert.deepEqual(r.skills, group[0].skills, '技能快照不一致');
  }
  const pairs = baseline.map((a) => {
    const b = candidate.find((r) => r.id === a.id);
    assert(b, '缺配对 ' + a.id);
    assert.deepEqual(a.base, b.base, '起始代码不同');
    return { id: a.id, baseline: a, candidate: b };
  });
  save(out, 'pairs.json', pairs);
  const a = totals(baseline),
    b = totals(candidate);
  const line = (r) =>
    [
      r.passedChecks + '/' + r.checks,
      Math.round(r.ms / 100) / 10,
      r.tokens ?? '未测',
      r.completed.join(', ') || '—',
    ].join(' | ');
  const totalsTable = [
    ['任务通过', 'passed'],
    ['外部检查通过', 'passedChecks'],
    ['耗时 ms', 'ms'],
    ['总 Token', 'tokens'],
    ['缓存读取', 'cached'],
    ['子任务授权', 'slots'],
    ['成功返回', 'completed'],
    ['验收角色读全源码并跑通测试', 'reviewersWithSourceAndTest'],
    ['观察到先红后绿的题数', 'redGreen'],
    ['测试执行', 'testRuns'],
    ['工具错误', 'blockedTools'],
  ];
  save(
    out,
    'report.md',
    [
      '# 同题开发对比',
      '',
      '模型 ' + all[0].model + '，候选技能 ' + candidate[0].skill + '。每题每组一次。',
      '',
      '| 指标 | 默认 | 技能 |',
      '|---|---:|---:|',
      ...totalsTable.map(
        ([label, key]) =>
          '| ' + label + ' | ' + (a[key] ?? '未测') + ' | ' + (b[key] ?? '未测') + ' |'
      ),
      '',
      '| 题目 | 默认检查 | 秒 | Token | 已返回角色 | 技能检查 | 秒 | Token | 已返回角色 |',
      '|---|---:|---:|---:|---|---:|---:|---:|---|',
      ...pairs.map(
        (x) => '| ' + x.id + ' | ' + line(x.baseline) + ' | ' + line(x.candidate) + ' |'
      ),
      '',
      '按组累加进程耗时。角色返回不代表验收合格。技能加载 ' +
        b.loaded +
        '/' +
        pairs.length +
        '，未加载或工具失败仍保留。详见 [逐题证据](pairs.json)。',
      '',
    ].join('\n')
  );
  return {
    stage: 'team-compare',
    pairs: pairs.length,
    baseline: a,
    candidate: b,
    ok: b.passed === pairs.length,
  };
}
module.exports = { compare, rowsFor, totals };
