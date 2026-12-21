'use strict';
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { dispatch } = require('../lib/pf.cjs');
const { save, json, hash } = require('../lib/files.cjs');
test('paired study compares identical responses and rejects invalid evidence', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'study-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = () => fs.mkdtempSync(path.join(root, 'sub'));
  const make = (round) => {
    const d = dir(),
      meta = dispatch(['plan', 'uw-p0', '33,35,37,57,68'], d);
    const metrics = json(path.join(d, 'config.json')).tests.map((test, i) => ({
      id: Number(test.description.slice(3)),
      answer: 'L1 复制失败',
      sessionId: round + '-' + i,
      auto: i === 0,
      assertions: test.assert.map((assertion) => ({
        assertion,
        pass: assertion.type === 'skill-used' || new RegExp(assertion.value).test('L1 复制失败'),
      })),
    }));
    save(d, 'metrics.json', metrics);
    save(
      d,
      'answers.json',
      metrics.map(({ id, answer }) => ({ id, answer }))
    );
    for (const name of ['answers', 'metrics']) meta.hashes[name] = hash(path.join(d, name + '.json'));
    save(d, 'result.json', { command: 'pf', ...meta, stage: 'live' });
    return d;
  };
  const a = make(1),
    b = make(2),
    study = dir();
  assert.throws(() => dispatch(['study', a, a], dir()), /重复/);
  const meta = dispatch(['study', a, b], study);
  save(study, 'result.json', { command: 'pf', ...meta });
  const blind = json(path.join(study, 'blind.json'));
  assert.equal(blind.length, 10);
  assert.deepEqual(Object.keys(blind[0]).sort(), ['answer', 'expected', 'n', 'prompt']);
  const votes = (name, items) => {
    save(study, name, items.join('\n'));
    return path.join(study, name);
  };
  const lines = blind.map(({ n }) => n + ' 1 partial');
  const j1 = votes('a', lines),
    j2 = votes('b', ['1 2 complete', ...lines.slice(1)]);
  const cmd = ['compare', study, j1, j2];
  assert.throws(() => dispatch(['compare', study, j1, j1], dir()), /重复评分文件/);
  assert.throws(() => dispatch(cmd, dir()), /裁决/);
  const result = dispatch([...cmd, votes('c', ['1 1 incomplete'])], dir());
  assert.equal(result.overall.p0.fp, 2);
  assert.equal(result.overall.p1.tn, 10);
  assert.equal(result.judgeAgreement, 0.9);
  assert.throws(() => dispatch(['compare', study, j1, votes('short', lines.slice(1))], dir()), /评分/);
  fs.appendFileSync(path.join(study, 'blind.json'), ' ');
  assert.throws(() => dispatch(cmd, dir()), /改变/);
  fs.appendFileSync(path.join(a, 'metrics.json'), ' ');
  assert.throws(() => dispatch(['study', a, b], dir()), /改变/);
});
test('independent text corpus measures both directions without treating it as a live round', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-bench-'));
  try {
    const x = dispatch(['benchmark', 'test/holdout.json'], out);
    assert.equal(x.total, 30);
    assert.equal(x.p0.fp, 4);
    assert.equal(x.p1.fp, 2);
    assert.equal(x.p1.fn, 2);
    assert.equal(x.p0.accuracy, x.p1.accuracy);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
