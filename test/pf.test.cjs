'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const { json, save } = require('../lib/files.cjs');

test('pf import → pair → grade keeps evidence separate, handles missing checks and detects edits', () => {
  const source = run(0, 'plan', 'examples/labels/cases.json').out;
  save(source, 'custom.json', [
    { id: 'A', prompt: 'choose', checks: { equals: 'a' }, expected: 'first' },
    { id: 'B', prompt: 'describe', expected: 'complete' },
    { id: 'C', prompt: 'choose', checks: { includes: ['c'] }, expected: 'third' },
  ]);
  const p = run(0, 'plan', path.join(source, 'custom.json'));
  const cfg = p.get('config');
  const rows = cfg.tests.map((t, i) => ({
    testCase: t,
    provider: { id: cfg.providers[0].id },
    success: i !== 2,
    failureReason: i === 2 ? 1 : 0,
    response: { output: ['a', 'b', 'd'][i] },
    gradingResult: {
      pass: i !== 2,
      componentResults: t.assert.map((assertion) => ({ assertion, pass: i !== 2 })),
    },
  }));
  save(source, 'data.json', { results: { results: rows.reverse() } });
  save(
    source,
    'old.json',
    p.get('cases').map((x) => ({ id: x.id, answer: 'old' }))
  );
  const imp = run(1, 'import', p.out, path.join(source, 'data.json'));
  assert.deepEqual(
    imp.get('metrics').map((x) => x.auto),
    [true, null, false]
  );
  const pairing = ['pair', p.out, path.join(source, 'old.json'), imp.out];
  const paired = run(0, ...pairing);
  assert.doesNotMatch(JSON.stringify(paired.get('blind')), /sessionId|auto|first":|checks|assertions/);
  const votes = paired.get('key').map(({ n, first }) => {
    const mark = [1, 2, 2][n - 1];
    return [n, first ? mark : 2, first ? 2 : mark, '按预期判定'].join(' ');
  });
  save(source, 'votes.txt', votes.join('\n'));
  const grade = ['grade', paired.out, path.join(source, 'votes.txt')];
  const result = run(1, ...grade);
  assert.equal(result.meta.conflicts, 2);
  save(source,'second.txt',[votes[0].replace(/^1 [12]/,'1 0'),...votes.slice(1)].join('\n'));
  save(source,'tie.txt',votes[0]);
  const review = ['grade',paired.out,'--review',grade[2],path.join(source,'second.txt')];
  const pending = run(1,...review);
  assert.equal(pending.meta.stage,'pending');
  assert.deepEqual(pending.get('disputed').map(x=>x.n),[1]);
  const final = run(1,...review,path.join(source,'tie.txt'));
  assert.equal(final.meta.voteHashes.length,3);
  assert.deepEqual(final.get('grades'),result.get('grades'));
  assert.equal(result.meta.unchecked, 1);
  assert.deepEqual(
    result.get('grades').map((r) => r.right),
    [1, 2, 2]
  );
  assert(fs.existsSync(path.join(result.out, 'report.md')));
  assert.match(fs.readFileSync(path.join(result.out, 'report.md'), 'utf8'), /contains.*c/);
  save(source, 'partial.txt', votes.slice(1).join('\n'));
  assert.match(run(2, 'grade', paired.out, path.join(source, 'partial.txt')).meta.error, /评分数量/);
  for (const [dir, f, cmd] of [
    [paired.out, 'metrics', grade],
    [run(0, ...pairing).out, 'blind', null],
    [imp.out, 'answers', pairing],
    [p.out, 'config', pairing],
  ]) {
    fs.appendFileSync(path.join(dir, f + '.json'), ' ');
    assert.match(run(2, ...(cmd ?? ['grade', dir, grade[2]])).meta.error, /已改变/);
  }
});

test('blind judge sees the complete rendered request including decision-only limits', () => {
  const p = run(0, 'plan', 'uw', '63'),
    cfg = p.get('config'),
    t = cfg.tests[0];
  const row = {
    testCase: t,
    provider: { id: cfg.providers[0].id },
    success: true,
    response: { output: '答卷' },
    gradingResult: {
      pass: true,
      componentResults: t.assert.map((assertion) => ({ assertion, pass: true })),
    },
  };
  save(p.out, 'data.json', { results: { results: [row] } });
  const imp = run(0, 'import', p.out, path.join(p.out, 'data.json'));
  const [item] = run(0, 'pair', p.out, path.join(imp.out, 'answers.json'), imp.out).get('blind');
  assert.equal(item.prompt, t.vars.request);
  assert.match(item.prompt, /不实际执行/);
  assert.equal(item.fixture, undefined);
});

function run(status, ...args) {
  const child = spawnSync(process.execPath, ['cli.cjs', 'pf', ...args], {
    cwd: path.resolve(__dirname, '..'),
    encoding: 'utf8',
    timeout: 20000,
  });
  assert.equal(child.status, status, child.stderr || child.stdout);
  const out = child.stdout.split(/\r?\n/)[0];
  const get = (f) => json(path.join(out, f + '.json'));
  return { out, get, meta: get(status === 2 ? 'error' : 'result') };
}

test('pf plan selects ten default UW cases, all cases or explicit IDs without disclosing expected answers', () => {
  const plan = run(0, 'plan', 'uw');
  const cfg = plan.get('config'),
    cases = plan.get('cases');
  assert.equal(cfg.tests.length, 10);
  assert.deepEqual(
    cases.map((c) => c.id),
    [16, 17, 23, 33, 35, 37, 53, 57, 63, 68]
  );
  assert.equal(cfg.tests[1].assert[0].type, 'not-skill-used');
  assert.equal(cfg.tests.filter((t) => t.assert[0].type === 'skill-used').length, 9);
  assert.equal(cfg.providers[0].config.sandbox_mode, 'read-only');
  for (const [i, t] of cfg.tests.entries()) {
    assert(!JSON.stringify(t).includes(cases[i].expected));
    assert.deepEqual(Object.keys(t.vars), ['request']);
  }
  assert.equal(run(0, 'plan', 'uw', 'all').get('cases').length, 84);
  assert.deepEqual(
    run(0, 'plan', 'uw', '78,16')
      .get('cases')
      .map((c) => c.id),
    [78, 16]
  );
  for (const ids of ['1,1', '99', '']) run(2, 'plan', 'uw', ids);
});
test('ordinary skill conversion keeps scoring private and rejects malformed checks', () => {
  const x = run(0, 'plan', 'examples/labels/cases.json');
  assert.deepEqual(x.get('config').tests[0].assert, [{ type: 'equals', value: 'bug' }]);
  const custom = path.join(x.out, 'source.json');
  const item = {
    id: 'foo',
    prompt: 'Title',
    expected: 'hidden',
    checks: { includes: ['A'], excludes: ['B'] },
  };
  save(x.out, 'source.json', [item]);
  const t = run(0, 'plan', custom).get('config').tests[0];
  assert.equal(t.vars.request, 'Title');
  assert.deepEqual(
    t.assert.map((a) => a.type),
    ['contains', 'not-contains']
  );
  fs.writeFileSync(custom, JSON.stringify([{ ...item, checks: { typo: 'x' } }]));
  run(2, 'plan', custom);
});
