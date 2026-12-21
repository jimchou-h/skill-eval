'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { json, save } = require('../lib/files.cjs');
test('groups repeated IDs separately and reverses direction including judge identity', () => {
  const { groups } = require('../lib/version.cjs');
  const record = {
    labels: ['V6', 'V6.1'],
    rows: [
      { id: 33, pass: 0, left: 2, right: 1, first: 0 },
      { id: 33, pass: 1, left: 1, right: 2, first: 1 },
      { id: 80, pass: 1, left: 0, right: 2, first: 0 },
    ],
  };
  const result = groups(record, 'V6.1');
  assert.deepEqual(
    result.map((x) => x.rows.map((r) => [r.left, r.right, r.first])),
    [[[1, 2, 1]], [[2, 1, 0]], [[2, 0, 1]]]
  );
  assert.equal(record.rows[0].left, 2);
});
test('a plan is not a live run and cannot be used to bypass review', () => {
  const { out } = cli(0, 'pf', 'plan', 'uw-p11');
  assert.match(cli(2, 'compare', 'uw', 'V6', 'V6.1', '--runs', out, out).meta.error, /现场/);
  assert.match(cli(2, 'compare', 'uw', 'V6', 'V6.1', '--review', out, 'missing').meta.error, /待评/);
});
function cli(status, ...args) {
  const x = spawnSync(process.execPath, ['cli.cjs', ...args], {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8',
  });
  assert.equal(x.status, status, x.stderr);
  const out = x.stdout.split(/\r?\n/)[0];
  return { out, meta: json(path.join(out, status === 2 ? 'error.json' : 'result.json')) };
}
test('P1.1 keeps old plans and supplies the ten shared requests', () => {
  const p = cli(0, 'pf', 'plan', 'uw-p11');
  const cases = json(path.join(p.out, 'cases.json'));
  assert.equal(cases.length, 10);
  assert.match(cases.at(-1).fixture, /CSV/i);
  assert(!json(path.join(cli(0, 'pf', 'plan', 'uw').out, 'cases.json')).at(-1).fixture);
});
test('unknown, unpaired, identical and invalid comparison options fail before model calls', () => {
  for (const args of [
    ['V6', 'V6'],
    ['V1', 'V6'],
    ['../V0', 'V6'],
    ['V6', 'V6.1', '--bad'],
  ])
    assert.match(cli(2, 'compare', 'uw', ...args).meta.error, /版本|参数/);
});
test('unified report exposes direction, per-item regressions and both automatic results', () => {
  const out = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'version-'));
  try {
    const row = { id: 35, pass: 0, first: 0, left: 2, right: 1, why: '缺全检' };
    const lab = {
      public: '1/1',
      hidden: '1/1',
      redGreen: '1/1',
      syntax: '1/1',
      duplicate: 0,
      reads: 1,
      handoff: 1,
      tests: 1,
      gaps: [],
    };
    const data = {
      versions: ['V6', 'V6.1'],
      labs: [lab, lab],
      scans: [
        { entryBytes: 1, markdownBytes: 1 },
        { entryBytes: 2, markdownBytes: 2 },
      ],
      groups: [
        { name: '历史首轮', rows: [row] },
        { name: '现场盲评', rows: [row] },
      ],
      runs: [0, 1].map(() => ({
        rows: [{ id: 35, auto: true, ms: 12, input: 12, cached: 3, output: 1, assertions: [] }],
      })),
    };
    const report = require('../lib/version-report.cjs').write(out, data, { source: out });
    assert.equal(report.gate.status, 'BLOCK');
    assert.equal(report.live.conflicts, 1);
    assert.equal(report.live.usage[0].uncached, 9);
    assert.equal(report.live.usage[0].commandBytes, null);
    const md = fs.readFileSync(path.join(out, 'report.md'), 'utf8');
    for (const s of ['V6 → V6.1', '缺全检', 'BLOCK', '现场盲评']) assert(md.includes(s));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
test('benchmark retains old columns and adds P1.1 version identity', () => {
  const { meta } = cli(0, 'pf', 'benchmark', 'test/holdout.json');
  assert.equal(meta.p1.fp, 2);
  assert.equal(meta.p11.fn, 0);
  assert(meta.p11Hash);
});
test('live collection, frozen workspace check, anonymous review and tamper protection', (t) => {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'uw-e2e-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const version = require('../lib/version.cjs'),
    runner = require('../lib/pf-runner.cjs'),
    adapter = require('../suites/uw/index.cjs');
  const pending = path.join(root, 'pending'),
    final = path.join(root, 'final');
  fs.mkdirSync(pending);
  fs.mkdirSync(final);
  const sides = ['V6', 'V6.1'];
  const calls = t.mock.method(runner, 'runLive', ({ out, config, skillDir }) => {
    const dir = path.join(out, 'promptfoo-demo'),
      wd = path.join(dir, 'workspace');
    const dst = path.join(wd, '.agents', 'skills', 'unified-dev-workflow');
    fs.mkdirSync(dst, { recursive: true });
    fs.mkdirSync(path.join(dst, 'references'));
    for (const file of Object.keys(require('../lib/files.cjs').tree(skillDir)).filter((x) =>
      x.endsWith('.md')
    ))
      fs.copyFileSync(path.join(skillDir, file), path.join(dst, file));
    const copy = structuredClone(config);
    copy.providers[0].config.working_dir = wd;
    save(dir, 'config.json', copy);
    const rows = config.tests.map((testCase, i) => ({
      testCase,
      provider: { id: config.providers[0].id },
      success: true,
      response: { output: '回答 ' + i, sessionId: path.basename(skillDir) + '-' + i },
      gradingResult: {
        componentResults: testCase.assert.map((assertion) => ({ assertion, pass: true })),
      },
    }));
    save(dir, 'result.json', { results: { results: rows } });
    return path.join(dir, 'result.json');
  });
  const full = t.mock.method(adapter, 'run', ({ out }) => {
    const totals = sides.map((version) => ({
      version,
      public: '1/1',
      hidden: '1/1',
      redGreen: '1/1',
      syntax: '1/1',
      duplicate: 0,
      reads: 1,
      handoff: 1,
      tests: 1,
      gaps: [],
    }));
    save(out, 'V6-V6.1.json', {
      labels: sides,
      rows: [{ id: 1, pass: 0, left: 2, right: 2, first: 0, why: '一致' }],
    });
    save(
      out,
      'versions.json',
      sides.map((version) => ({ version, entryBytes: 1, markdownBytes: 1 }))
    );
    return { totals };
  });
  const base = ['uw', ...sides];
  const result = version.run(pending, [...base, '--live']);
  assert.equal(result.gate.status, 'REVIEW');
  save(pending, 'result.json', { command: 'compare', ...result });
  const blind = json(path.join(pending, 'blind.json'));
  assert.equal(blind.length, 10);
  assert(!JSON.stringify(blind).includes('sessionId'));
  const votes = path.join(root, 'votes.txt');
  save(root, 'votes.txt', blind.map((x) => x.n + ' 2 2 均完整').join('\n'));
  const args = [...base, '--review', pending, votes];
  assert.equal(version.run(final, args).gate.status, 'PASS');
  assert.equal(calls.mock.callCount(), 2);
  assert.equal(full.mock.callCount(), 1);
  fs.appendFileSync(path.join(pending, 'blind.json'), ' ');
  assert.throws(() => version.run(root, args), /已改变/);
  assert.throws(
    () => version.run(root, [...base, '--runs', path.join(pending, 'V6.1'), path.join(pending, 'V6')]),
    /哈希/
  );
});
test('two independent reviews require a third vote just for disagreements', (t) => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'uw-review-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { adjudicate } = require('../lib/version.cjs');
  const key = [
    { n: 1, id: 33, first: 1, pass: 0 },
    { n: 2, id: 68, first: 0, pass: 0 },
  ];
  const files = ['1 1 2 缺值\n2 1 1 不全', '1 2 2 无缺\n2 1 1 均缺', '1 1 2 值未测'].map((s, i) => {
    save(dir, i + '.txt', s);
    return path.join(dir, i + '.txt');
  });
  assert.throws(() => adjudicate(key, files.slice(0, 2)), /裁决.*1/);
  assert.throws(() => adjudicate(key, [files[0], files[0]]), /重复/);
  const result = adjudicate(key, files);
  assert.equal(result.agreement, 0.5);
  assert.equal(result.rows[0].right, 1);
  assert.equal(result.rows[0].why, '值未测');
});
