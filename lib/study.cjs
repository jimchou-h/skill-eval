'use strict';
const assert = require('node:assert/strict');
const { randomInt } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { save, hash, lines, csv, json } = require('./files.cjs');
const { realpathSync } = require('node:fs');
const { compare: statistics, metrics: measure } = require('./agreement.cjs');
const files = ['blind', 'key'];
const selection = '33,35,37,57,68';
function misses(test, answer) {
  return test.assert
    .slice(1)
    .filter((a) => !new RegExp(a.value).test(answer))
    .map((a) => a.value);
}
function benchmark(out, args) {
  assert.equal(args.length, 1, '需要一个带分数的文本集');
  const uw = require('../suites/uw/pf.cjs');
  const data = json(args[0]);
  assert(Array.isArray(data) && data.length, '空样本');
  const seen = new Set();
  const rows = data.map(({ id, score, answer }, i) => {
    assert(
      Number.isInteger(id) &&
        selection.split(',').includes(String(id)) &&
        [0, 1, 2].includes(score) &&
        typeof answer === 'string' &&
        answer.trim(),
      '无效样本 ' + (i + 1)
    );
    const k = JSON.stringify([id, answer]);
    assert(!seen.has(k), '重复样本');
    seen.add(k);
    const row = { n: i + 1, id, score };
    for (const v of ['p0', 'p1', 'p11']) {
      const failed = misses(
        v === 'p11' ? require('../suites/uw/p11.cjs').test(id, '') : uw.test(id, '', v),
        answer
      );
      row[v] = !failed.length;
      row[v + 'Miss'] = failed.join(' / ');
    }
    return row;
  });
  save(out, 'rows.csv', csv(rows));
  return {
    stage: 'benchmark',
    total: rows.length,
    corpusHash: hash(args[0]),
    p11Hash: hash(require.resolve('../suites/uw/p11.cjs')),
    p11: measure(rows, 'p11'),
    rulesHash: hash(require.resolve('../suites/uw/pf.cjs')),
    p0: measure(rows, 'p0'),
    p1: measure(rows, 'p1'),
  };
}
function study(out, dirs, { verify, seal, plan, get }) {
  assert(dirs.length >= 2, '至少两轮');
  const p0 = plan('uw-p0', selection),
    p1 = plan('uw', selection);
  const sessions = new Set(),
    items = [],
    sources = [];
  for (const [i, d] of dirs.entries()) {
    const meta = verify(d, ['live'], ['config', 'cases', 'answers', 'metrics']);
    const config = get(d, 'config'),
      metrics = get(d, 'metrics'),
      answers = get(d, 'answers');
    const version = isDeepStrictEqual(config, p0.config) ? 'p0' : 'p1';
    if (version === 'p1') assert.deepEqual(config, p1.config, '计划、题序或断言不匹配');
    assert.deepEqual(get(d, 'cases'), p0.cases, '题面有变化');
    assert.equal(metrics.length, p0.cases.length);
    assert.deepEqual(
      answers,
      metrics.map(({ id, answer }) => ({ id, answer }))
    );
    sources.push({ dir: d, version, hashes: meta.hashes });
    for (const [j, m] of metrics.entries()) {
      const { id, expected } = p0.cases[j],
        test = config.tests[j],
        prompt = test.vars.request;
      assert.equal(m.id, id);
      assert(typeof m.answer === 'string' && m.answer.trim());
      assert(m.sessionId && !sessions.has(m.sessionId), '缺少会话或重复会话');
      sessions.add(m.sessionId);
      assert.deepEqual(
        m.assertions.map((a) => a.assertion),
        test.assert
      );
      const loaded = m.assertions[0].pass;
      assert.equal(typeof loaded, 'boolean', '缺加载证据');
      const row = { round: i + 1, id, loaded, sessionId: m.sessionId, ms: m.ms ?? null };
      for (const [name, p] of Object.entries({ p0, p1 })) {
        const failed = misses(p.config.tests[j], m.answer);
        row[name] = loaded && failed.length === 0;
        row[name + 'Miss'] = failed.join(' / ');
      }
      assert.equal(row[version], m.auto, '自动结论与原始执行不一致');
      items.push({ row, prompt, expected, answer: m.answer });
    }
  }
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  save(
    out,
    'blind.json',
    items.map(({ row, ...x }, i) => ({ n: i + 1, ...x }))
  );
  save(
    out,
    'key.json',
    items.map(({ row }, i) => ({ n: i + 1, ...row }))
  );
  return seal(out, 'study', files, {
    total: items.length,
    sources,
    rulesHash: hash(require.resolve('../suites/uw/pf.cjs')),
  });
}
function vote(file, count) {
  const map = new Map();
  for (const line of lines(file)) {
    const m = line.trim().match(/^([1-9]\d*)\s+([012])\s+(.+)$/);
    assert(m && +m[1] <= count && !map.has(+m[1]), '评分格式、序号或重复评分错误');
    map.set(+m[1], { score: +m[2], reason: m[3] });
  }
  return map;
}
function compare(out, [dir, ...judges], { verify, get }) {
  const meta = verify(dir, ['study'], files);
  assert([2, 3].includes(judges.length), '需要两份评分和可选裁决');
  assert(new Set(judges.map((f) => realpathSync(f))).size === judges.length, '重复评分文件');
  const key = get(dir, 'key');
  const [a, b, c] = judges.map((f) => vote(f, key.length));
  assert(a.size === key.length && b.size === key.length, '评分不完整');
  const disagreements = key.filter(({ n }) => a.get(n).score !== b.get(n).score).map((r) => r.n);
  assert(
    (c?.size ?? 0) === disagreements.length && disagreements.every((n) => c?.has(n)),
    '需要且仅需以下序号的独立裁决 ' + disagreements.join(',')
  );
  const rows = key
    .map((r) => {
      const x = a.get(r.n),
        y = b.get(r.n),
        z = c?.get(r.n);
      return {
        ...r,
        judge1: x.score,
        judge2: y.score,
        why1: x.reason,
        why2: y.reason,
        tie: z?.reason ?? '',
        score: z?.score ?? x.score,
      };
    })
    .sort((x, y) => x.round - y.round || x.id - y.id);
  const stats = statistics(rows);
  save(out, 'rows.json', rows);
  save(out, 'rows.csv', csv(rows));
  save(
    out,
    'rounds.csv',
    csv(
      stats.rounds.flatMap(({ round, p0, p1 }) => [
        { round, version: 'p0', ...p0 },
        { round, version: 'p1', ...p1 },
      ])
    )
  );
  return {
    stage: 'compare',
    sessions: rows.length,
    loaded: rows.filter((r) => r.loaded).length,
    meanMs: rows.every((r) => Number.isFinite(r.ms))
      ? rows.reduce((sum, r) => sum + r.ms, 0) / rows.length
      : null,
    full: rows.filter((r) => r.score === 2).length,
    ...stats,
    judgeAgreement: 1 - disagreements.length / rows.length,
    disagreements,
    studyHashes: meta.hashes,
    rulesHash: meta.rulesHash,
    voteHashes: judges.map(hash),
  };
}
module.exports = { study, compare, benchmark, vote };
