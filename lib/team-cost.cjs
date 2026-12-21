'use strict';
const assert = require('node:assert/strict');
const { save } = require('./files.cjs');

// Inputs include cached reads. These dimensions overlap and must not be added together.
function profile(m) {
  const events = m.events;
  const agent = new Map(events.filter((e) => e.role).map((e) => [e.id, e]));
  const tests = events.filter((e) => e.command === 'node test.cjs' && e.ok);
  const seen = new Map();
  let sameActor = 0,
    independent = 0,
    mainRepeat = 0,
    other = 0;
  const comparable = Array.isArray(m.decisions) && tests.every((e) => e.candidate);
  if (comparable)
    for (const e of tests) {
      const actor = e.parent ? agent.get(e.parent)?.role : 'main';
      const prior = seen.get(e.candidate) ?? new Set();
      if (prior.size) {
        if (prior.has(actor)) sameActor++;
        else if (['reviewer', 'adversary'].includes(actor)) independent++;
        else if (actor === 'main') mainRepeat++;
        else other++;
      }
      if (e.exitCode === 0) prior.add(actor);
      seen.set(e.candidate, prior);
    }
  const breakdown = m.breakdown;
  const handoffs = [...agent.values()].filter((e) => e.ok);
  const chars = (key) => (!m.steps ? null : sum(handoffs, key));
  const reasons = {};
  for (const e of events.filter((e) => e.ok === false)) {
    const key = e.errorKind || 'unknown';
    reasons[key] = (reasons[key] || 0) + 1;
  }
  const docReads = events.filter(
    (e) => e.ok && e.tool === 'Read' && e.file?.endsWith('.md') && e.file !== 'tasks.md'
  );
  const docs = events.filter((e) => e.ok && e.tool === 'Skill').concat(docReads);
  return {
    cacheMiss: m.cached != null && m.input != null ? m.input - m.cached : null,
    main: breakdown?.main.tokens ?? null,
    mainInput: breakdown?.main.input ?? null,
    mainOutput: breakdown?.main.output ?? null,
    firstMainInput: breakdown ? m.steps.find((s) => !s.parent)?.input ?? null : null,
    lastMainInput: breakdown ? m.steps.findLast((s) => !s.parent)?.input ?? null : null,
    ...Object.fromEntries(
      ['builder', 'reviewer', 'adversary'].map((name) => [
        name,
        breakdown ? breakdown.roles[name]?.tokens ?? 0 : null,
      ])
    ),
    turns: breakdown ? m.steps.length : null,
    mainTurns: breakdown?.main.turns ?? null,
    sentChars: chars('sentChars'),
    replyChars: chars('replyChars'),
    docChars: m.steps ? sum(docs, 'replyChars') : null,
    docReads: docs.length,
    testCalls: tests.length,
    testFailures: tests.filter((e) => e.exitCode > 0).length,
    sameActor: comparable ? sameActor : null,
    mainRepeat: comparable ? mainRepeat : null,
    independent: comparable ? independent : null,
    otherRepeat: comparable ? other : null,
    reasons,
    denials: m.decisions ? m.decisions.filter((d) => d.reason).length : null,
  };
}
function sum(rows, key) {
  return rows.every((r) => Number.isFinite(r[key])) ? rows.reduce((n, r) => n + r[key], 0) : null;
}
function aggregate(rows) {
  const result = {};
  for (const key of Object.keys(rows[0].cost)) {
    if (key === 'reasons') {
      result.reasons = {};
      for (const { cost } of rows)
        for (const [name, n] of Object.entries(cost.reasons))
          result.reasons[name] = (result.reasons[name] || 0) + n;
    } else
      result[key] = sum(
        rows.map((r) => r.cost),
        key
      );
  }
  return result;
}
function study(out, dirs) {
  const { rowsFor, totals } = require('./team-compare.cjs');
  const seen = new Set(),
    rounds = [[]];
  for (const d of dirs) {
    if (d === '--round') rounds.push([]);
    else rounds.at(-1).push(...rowsFor(d, seen));
  }
  assert(rounds.length >= 2 && rounds.every((r) => r.length), '请用 --round 分隔至少两轮完整配对');
  const all = rounds.flat(),
    a = all.filter((r) => !r.skill),
    b = all.filter((r) => r.skill);
  assert(
    a.length &&
      b.length &&
      new Set(all.map((r) => r.project)).size === 1 &&
      new Set(all.map((r) => r.model)).size === 1,
    '缺组或混用模型、题库'
  );
  for (const r of b) assert.deepEqual(r.skills, b[0].skills, '技能快照不一致');
  const ids = [...new Set(all.map((r) => r.id))];
  const pairs = rounds.flatMap((rows, i) =>
    ids.map((id) => {
      const left = rows.filter((r) => r.id === id && !r.skill),
        right = rows.filter((r) => r.id === id && r.skill);
      assert(left.length === 1 && right.length === 1, '缺题或重复 ' + id + ' 第' + (i + 1) + '轮');
      const [baseline] = left,
        [candidate] = right;
      assert.deepEqual(baseline.base, candidate.base, '起始代码不同');
      assert.deepEqual(baseline.base, a.find((x) => x.id === id).base, '轮次间起始代码不同');
      return { round: i + 1, id, baseline, candidate };
    })
  );
  const group = (rows) => {
    const result = { ...totals(rows), cost: aggregate(rows) };
    result.meanMainInput = result.cost.mainTurns
      ? result.cost.mainInput / result.cost.mainTurns
      : null;
    return result;
  };
  const summaries = (items) => ({
    baseline: group(items.map((x) => x.baseline)),
    candidate: group(items.map((x) => x.candidate)),
  });
  const byTask = ids.map((id) => ({ id, ...summaries(pairs.filter((x) => x.id === id)) }));
  const byRound = rounds.map((_, i) => ({
    round: i + 1,
    ...summaries(pairs.filter((x) => x.round === i + 1)),
  }));
  const { baseline, candidate } = summaries(pairs);
  save(out, 'pairs.json', pairs);
  save(out, 'groups.json', { byTask, byRound });
  const show = (x) => x ?? '未测';
  const delta = (x, y) => (x == null || y == null ? '未测' : y - x);
  const labels = {
    passedChecks: '通过的外部检查',
    passed: '通过的任务',
    ms: '累计耗时 ms',
    input: '输入 Token',
    cached: '缓存读取 Token',
    output: '输出 Token',
    tokens: '总 Token',
    completed: '返回的子任务',
    blockedTools: '工具错误',
    cacheMiss: '输入扣除缓存',
    main: '主会话 Token',
    mainInput: '主会话输入',
    mainOutput: '主会话输出',
    builder: '开发 Token',
    reviewer: '规格验收 Token',
    adversary: '对抗验收 Token',
    turns: '有用量的响应',
    mainTurns: '主会话有用量的响应',
    sentChars: '派工描述字符',
    replyChars: '子任务回包字符',
    docChars: '技能文档回包字符',
    testCalls: '已执行测试命令',
    testFailures: '测试非零退出',
    mainRepeat: '主会话复核相同版本',
    sameActor: '同一角色重复已绿验证',
    independent: '验收角色独立复验',
    denials: '执行前拦截',
    loaded: '目标技能成功加载',
    reviewersWithSourceAndTest: '读全源码并验绿的验收角色',
    redGreen: '有红绿轨迹的任务',
  };
  const table = (keys, x, y) =>
    keys.map(
      (k) =>
        '| ' +
        labels[k] +
        ' | ' +
        show(x[k]) +
        ' | ' +
        show(y[k]) +
        ' | ' +
        delta(x[k], y[k]) +
        ' |'
    );
  save(
    out,
    'report.md',
    [
      '# 多轮同题评测',
      '',
      rounds.length + ' 轮，' + ids.length + ' 题。每轮每题两组各一次。',
      '',
      '| 指标 | 默认 | 技能 | 差值 |',
      '|---|---:|---:|---:|',
      ...table(
        [
          'passedChecks',
          'passed',
          'ms',
          'input',
          'cached',
          'output',
          'tokens',
          'completed',
          'loaded',
          'reviewersWithSourceAndTest',
          'redGreen',
          'blockedTools',
        ],
        baseline,
        candidate
      ),
      ...table(
        [
          'cacheMiss',
          'main',
          'mainInput',
          'mainOutput',
          'builder',
          'reviewer',
          'adversary',
          'turns',
          'mainTurns',
          'sentChars',
          'replyChars',
          'docChars',
          'testCalls',
          'testFailures',
          'mainRepeat',
          'sameActor',
          'independent',
          'denials',
        ],
        baseline.cost,
        candidate.cost
      ),
      '',
      '| 轮次 | 任务 | 默认通过项 | 技能通过项 | 默认 ms | 技能 ms | 默认 Token | 技能 Token |',
      '|---|---|---:|---:|---:|---:|---:|---:|',
      ...pairs.map(
        ({ round, id, baseline: x, candidate: y }) =>
          '| ' +
          [round, id, x.passedChecks, y.passedChecks, x.ms, y.ms, x.tokens, y.tokens]
            .map(show)
            .join(' | ') +
          ' |'
      ),
      '',
      '输入已含缓存，主子角色用量也已包含在总量中。交接与文档长度以字符计。详见 [分组统计](groups.json) 和 [逐题证据](pairs.json)。',
      '',
    ].join('\n')
  );
  return {
    stage: 'team-study',
    rounds: rounds.length,
    total: pairs.length,
    baseline,
    candidate,
    ok: candidate.passed === pairs.length,
  };
}
module.exports = { profile, study };
