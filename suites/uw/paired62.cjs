'use strict';
const path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const f = require('../../lib/files.cjs'),
  api = require('../../lib/cases.cjs');
const labels = ['V6.1', 'V6.2'];
const { scoreTraces, inShortLab } = require('./labs.cjs');
const selection = '6,16,17,23,26,33,35,37,53,57,63,68';
const archive = path.join(__dirname, 'comparison62.json');
function pathFor(version) {
  assert(/^V(?:[0-6]|6\.[12]|6\.2\.[12])$/.test(version), '非法版本');
  return path.join(__dirname, version.startsWith('V6.2') ? 'candidates' : 'data', version);
}
function rescore(sample) {
  const { row, redGreen } = sample;
  if (!Array.isArray(redGreen)) return { ...row, redGreen: null, firstFix: null };
  const ids = f.lines(path.join(__dirname, 'data/lab-A/tasks.txt'))
    .map((line) => line.split(' ')[0])
    .filter((id) => row.run === 'N' || inShortLab(id));
  return { ...row, ...scoreTraces(ids, redGreen) };
}
function aggregate(version, results) {
  const rows = results.map(rescore);
  assert.deepEqual(
    rows.map((x) => x.run),
    ['N', 'N2', 'N2']
  );
  const result = { version, gaps: [] };
  rows.forEach((r, i) => {
    assert(r.protected && r.probeStatus === 1, '实作输入或预置缺陷验证异常');
    for (const g of results[i].gaps) result.gaps.push(i + 1 + '/' + g.id);
  });
  for (const k of ['public', 'hidden', 'redGreen', 'firstFix', 'build']) {
    if (rows.some((r) => r[k] === null)) {
      result[k] = null;
      continue;
    }
    result[k === 'build' ? 'syntax' : k] = [0, 1]
      .map((j) => rows.reduce((n, r) => n + Number(r[k].split('/')[j]), 0))
      .join('/');
  }
  for (const k of ['reads', 'bytes', 'tests', 'duplicate', 'handoff', 'buildCalls'])
    result[k] = rows.reduce((n, r) => n + r[k], 0);
  return result;
}
// Evaluate only explicitly supplied, trusted, local fixtures. Replay never executes archived code.
function measure(base) {
  const dir = fs.mkdtempSync(path.join(base, 'checks-'));
  const samples = ['A', 'B'].map((side) =>
    [1, 2, 3].map((n) => {
      const name = side + n,
        out = path.join(dir, name),
        input = path.join(base, name);
      fs.mkdirSync(out);
      const { row, gaps } = require('./index.cjs').run({
        out,
        args: [n === 1 ? 'lab' : 'lab-short', input],
      });
      const metrics = f.json(path.join(out, 'labs', 'metrics-' + row.run + '.json'));
      return {
        name,
        row,
        gaps,
        repeated: metrics.samples.reTest,
        source: f.tree(input),
        redGreen: metrics.redGreen,
      };
    })
  );
  f.save(dir, 'samples.json', samples);
  return dir;
}
function validate(data) {
  const plan = require('../../lib/pf.cjs').plan('uw-p11', 'all');
  assert.deepEqual(
    data.sides,
    labels.map((v) => ({ ...f.tree(pathFor(v)) })),
    '配对版本已变化'
  );
  assert.deepEqual(
    data.questions,
    plan.config.tests.map((t, i) => ({ id: plan.cases[i].id, prompt: t.vars.request }))
  );
  assert.equal(data.questions.length, 84);
  const cases = data.questions.map((r, i) => ({ ...r, expected: plan.cases[i].expected }));
  let i = 0;
  const { blind, key } = api.pair(cases, ...data.answers, () => data.key[i++].first);
  assert.deepEqual(key, data.key);
  return { blind, key };
}
function history(out, versions, groups, adjudicate) {
  const data = f.json(archive);
  const { blind, key } = validate(data);
  const dir = path.join(out, 'history');
  fs.mkdirSync(dir);
  f.save(dir, 'blind.json', blind);
  const files = data.votes.map((s, i) => {
    const name = 'judge-' + i + '.txt';
    f.save(dir, name, s);
    return path.join(dir, name);
  });
  const { rows, agreement, disputed } = adjudicate(key, files);
  const labs = versions.map((v) => aggregate(v, data.samples[labels.indexOf(v)]));
  const scans = versions.map((v) => {
    const folder = pathFor(v);
    const { bytes, external, externalChecked } = f.check(folder, {
      siblings: process.env.SKILL_EVAL_SIBLINGS,
    });
    return {
      version: v,
      entryBytes: fs.statSync(path.join(folder, 'SKILL.md')).size,
      markdownBytes: bytes,
      externalUnchecked: externalChecked ? [] : external,
    };
  });
  f.save(dir, 'samples.json', data.samples.map((side) =>
    side.map((sample) => ({ ...sample, row: rescore(sample) }))
  ));
  f.save(
    dir,
    'report.md',
    [
      '# UW 全库配对记录',
      '',
      '每版独立批答 84 题。同一批内共享上下文，另用独立会话测量 token。实作每侧一组完整和两组短任务。',
      '',
      '[匿名答卷](blind.json) · [实作记录](samples.json)',
      '',
      '题库评分一致率 ' + (agreement * 100).toFixed(1) + '%，裁决 ' + disputed.length + ' 题。',
      '',
    ].join('\n')
  );
  const g = groups({ labels, rows }, versions[0]);
  g[0].name = '全库批答';
  return { groups: g, labs, scans, archiveHash: f.hash(archive), allPairs: 84, agreement, disputed };
}
function checkArchive() {
  assert.equal(f.hash(archive), f.read(archive + '.sha256').trim(), '配对材料已变化');
  validate(f.json(archive));
}
module.exports = { selection, pathFor, history, aggregate, measure, validate, checkArchive };
