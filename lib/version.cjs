'use strict';
const assert = require('node:assert/strict');
const path = require('node:path'),
  fs = require('node:fs');
const { save, json, hash, lines, tree, verifyTree } = require('./files.cjs');
const { release, frozen } = require('../suites/uw/releases.cjs');
const paired = require('../suites/uw/paired62.cjs');
const api = require('./cases.cjs'),
  pf = require('./pf.cjs');
const pairs = [
  ['V0', 'V5'],
  ['V0', 'V6'],
  ['V6', 'V6.1'],
  ['V6.1', 'V6.2'],
];
const read = (dir, name) => json(path.join(dir, name + '.json'));
const docs = (v) =>
  Object.fromEntries(Object.entries(tree(paired.pathFor(v))).filter(([k]) => k.endsWith('.md')));
function groups(record, old) {
  const rows = record.rows.map((r) =>
    record.labels[0] === old ? r : { ...r, left: r.right, right: r.left, first: 1 - r.first }
  );
  return [
    { name: '历史首轮', rows: rows.filter((r) => !r.pass) },
    { name: '重点复测', rows: rows.filter((r) => r.pass && r.id <= 78) },
    { name: '新增复测', rows: rows.filter((r) => r.pass && r.id > 78) },
  ].filter((g) => g.rows.length);
}
function mkdir(parent, name) {
  const d = path.join(parent, name);
  fs.mkdirSync(d);
  return d;
}
function capture(out, v, plan) {
  const d = mkdir(out, v);
  const ids = plan.cases.map((c) => c.id).join(',');
  const r = pf.dispatch(['live', 'uw-p11', ids, paired.pathFor(v)], d);
  save(d, 'result.json', { command: 'pf', ...r });
  return d;
}
function verifyLive(d, v, plan, sessions) {
  const m = read(d, 'result');
  assert(m.command === 'pf' && m.stage === 'live' && m.sources.length === 1, '需要完整现场采集');
  for (const key of ['config', 'cases', 'answers', 'metrics'])
    assert.equal(hash(path.join(d, key + '.json')), m.hashes[key], key + ' 已改变');
  for (const k of ['config', 'cases']) assert.deepEqual(read(d, k), plan[k], '现场题面或判据不同');
  const raw = m.sources[0].file,
    dir = path.dirname(raw);
  assert.equal(path.dirname(dir), path.resolve(d), '现场证据目录不匹配');
  assert.equal(hash(raw), m.sources[0].sha256, '现场原始结果已改变');
  const workspace = path.join(dir, 'workspace');
  const cfg = read(dir, 'config'),
    provider = cfg.providers[0];
  assert.deepEqual(cfg.tests, plan.config.tests);
  assert.equal(provider.id, plan.config.providers[0].id);
  assert.equal(provider.config.working_dir, workspace);
  for (const [k, value] of Object.entries(plan.config.providers[0].config))
    assert.deepEqual(provider.config[k], value);
  verifyTree(path.join(workspace, '.agents', 'skills', release.skill), docs(v));
  const rows = require('./pf-import.cjs')
    .importResults({ config: plan.config, files: [raw] })
    .map((r, i) => ({ ...r, id: plan.cases[i].id }));
  assert.deepEqual(rows, read(d, 'metrics'), '现场指标不符');
  assert.deepEqual(
    rows.map(({ id, answer }) => ({ id, answer })),
    read(d, 'answers')
  );
  for (const r of rows) {
    assert(r.sessionId && !sessions.has(r.sessionId), '缺少独立会话或重复采集');
    sessions.add(r.sessionId);
    assert(typeof r.auto === 'boolean' && r.fileChanges === 0, '现场检查缺失或检测到文件修改');
  }
  const original = json(raw).results.results;
  for (const row of rows) {
    const source = original[row.source.index].response.raw;
    const items = (typeof source === 'string' ? JSON.parse(source) : source)?.items;
    const commands = items?.filter((x) => x.type === 'command_execution');
    row.commandBytes = commands?.every((c) => typeof c.aggregated_output === 'string')
      ? commands.reduce((sum, c) => sum + Buffer.byteLength(c.aggregated_output), 0)
      : null;
  }
  return { version: v, dir: path.resolve(d), source: m.sources[0], rows };
}
function history(out, versions, pair) {
  if (pair.includes('V6.2')) return paired.history(out, versions, groups, adjudicate);
  const d = mkdir(out, 'history');
  const result = require('../suites/uw/index.cjs').run({
    out: d,
    args: ['full', process.env.SKILL_EVAL_SIBLINGS],
  });
  const record = read(d, pair.join('-'));
  assert.deepEqual(record.labels, pair);
  const scans = read(d, 'versions');
  return {
    groups: groups(record, versions[0]),
    labs: versions.map((v) => result.totals.find((x) => x.version === v)),
    scans: versions.map((v) => scans.find((x) => x.version === v)),
    frozenFiles: result.frozenFiles,
    digestMismatches: result.historicalV6Mismatches,
    allPairs: result.pairs,
  };
}
function adjudicate(key, files) {
  assert(new Set(files.map((f) => fs.realpathSync(f))).size === files.length, '重复评分文件');
  return combineVotes(key, files.map(lines), files.map(hash));
}
function combineVotes(key, ballots, votes, allowPending = false) {
  assert(ballots.length >= 1 && ballots.length <= 3);
  const first = ballots[0],
    rows = api.grade(key, first);
  const result = { rows, votes, judges: 1 };
  if (ballots.length === 1) return result;
  const second = api.grade(key, ballots[1]);
  const disputed = rows
    .filter((r, i) => r.left !== second[i].left || r.right !== second[i].right)
    .map((r) => r.n);
  const tie = ballots[2] || [];
  if (allowPending && disputed.length && ballots.length === 2)
    return { judges: 2, votes, disputed, agreement: 1 - disputed.length / key.length };
  const index = (s) => Number(s.trim().split(/\s+/)[0]);
  assert(
    tie.length === disputed.length && tie.every((s) => disputed.includes(index(s))),
    '需要且仅需裁决序号 ' + disputed.join(',')
  );
  return {
    ...result,
    judges: 2,
    disputed,
    agreement: 1 - disputed.length / key.length,
    rows: api.grade(key, [...first.filter((s) => !disputed.includes(index(s))), ...tie]),
  };
}
function run(out, [suite, left, right, ...args]) {
  if (suite === 'uw' && left === 'V6.2.1' && right === 'V6.2.2') {
    assert(!args.length, 'P3 回放仅使用冻结记录');
    return require('../suites/uw/paired622.cjs').replay(out);
  }
  if (suite === 'uw' && left === 'V6.2' && right === 'V6.2.1') {
    assert(!args.length, '三轮配对使用已冻结的现场及实作证据');
    return require('../suites/uw/paired621.cjs').replay(out);
  }
  const versions = [left, right],
    pair = pairs.find((p) => left !== right && p.includes(left) && p.includes(right));
  assert(suite === 'uw' && pair, '版本无配对历史，支持 V0/V5、V0/V6、V6/V6.1、V6.1/V6.2 及反向');
  const [mode, a, b] = args;
  assert(
    !args.length ||
      (mode === '--live' && args.length === 1) ||
      (mode === '--runs' && args.length === 3) ||
      (mode === '--review' && args.length >= 3 && args.length <= 5),
    '比较参数错误'
  );
  frozen();
  const identities = versions.map(docs);
  const plan = pf.plan('uw-p11', pair.includes('V6.2') ? paired.selection : undefined);
  if (pair.includes('V6.2')) paired.checkArchive();
  let data, review;
  if (mode === '--review') {
    const previous = read(a, 'result');
    assert(previous.command === 'compare' && previous.stage === 'pending', '需要待评版本比较目录');
    for (const file of ['snapshot', 'key', 'blind'])
      assert.equal(hash(path.join(a, file + '.json')), previous.hashes[file], file + ' 已改变');
    data = read(a, 'snapshot');
    assert.deepEqual(data.versions, versions, '版本顺序已改变');
    assert.deepEqual(data.identities, identities);
    assert.deepEqual(data.plan, plan);
    const key = read(a, 'key');
    const { rows, ...votes } = adjudicate(key, args.slice(2));
    assert.equal(rows.length, plan.cases.length);
    rows.forEach((r, i) => assert.equal(r.id, plan.cases[i].id));
    data.groups.push({ name: '现场盲评', rows });
    review = { source: path.resolve(a), hashes: previous.hashes, ...votes };
  } else {
    let runs;
    if (mode) {
      const sessions = new Set();
      runs = versions.map((v, i) =>
        verifyLive(mode === '--live' ? capture(out, v, plan) : [a, b][i], v, plan, sessions)
      );
      const items = plan.cases.map(({ id, expected }, i) => ({
        id,
        expected,
        prompt: plan.config.tests[i].vars.request,
      }));
      const { key, blind } = api.pair(items, runs[0].rows, runs[1].rows);
      save(out, 'key.json', key);
      save(out, 'blind.json', blind);
    }
    data = {
      versions,
      identities,
      ...history(out, versions, pair),
      ...(runs ? { runs, plan } : {}),
    };
  }
  save(out, 'snapshot.json', data);
  const stage = review ? 'graded' : data.runs ? 'pending' : 'offline';
  const hashes = Object.fromEntries(
    (stage === 'pending' ? ['snapshot', 'blind', 'key'] : ['snapshot']).map((k) => [
      k,
      hash(path.join(out, k + '.json')),
    ])
  );
  const report = require('./version-report.cjs').write(out, data, review);
  return { stage, versions, hashes, review, ...report, ok: report.gate.status === 'PASS' };
}
module.exports = { run, groups, adjudicate, verifyLive, combineVotes };
