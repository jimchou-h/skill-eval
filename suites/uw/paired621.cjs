'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { randomInt, createHash } = require('node:crypto');
const f = require('../../lib/files.cjs'),
  api = require('../../lib/cases.cjs');
const { pathFor } = require('./paired62.cjs');
const versions = ['V6.2', 'V6.2.1'],
  passes = [1, 2, 3];
const selection = '6,23,36,57,63,73';
const plan = () => require('../../lib/pf.cjs').plan('uw-p11', selection);
const archive = path.join(__dirname, 'comparison621.json');
const digest = (s) => createHash('sha256').update(s).digest('hex');
const current = () => versions.map((v) => ({ ...f.tree(pathFor(v)) }));
const fingerprint = () => digest(JSON.stringify(plan()));
function measure(base, verify = false) {
  // Only run trusted, local fixture code during collection.
  const dir = fs.mkdtempSync(path.join(base, 'labs-'));
  const samples = passes.map((n) =>
    ['A', 'B'].map((side) => {
      const name = side + n,
        input = path.join(base, name),
        out = path.join(dir, name);
      fs.mkdirSync(out);
      const source = f.tree(input);
      const { row, gaps } = require('./index.cjs').run({ out, args: ['lab-short', input] });
      f.verifyTree(input, source);
      const { redGreen } = f.json(path.join(out, 'labs', 'metrics-N2.json'));
      return { name, source, row, gaps, redGreen };
    })
  );
  if (verify)
    assert.deepEqual(
      JSON.parse(JSON.stringify(samples)),
      f.json(path.join(base, 'samples.json')),
      '实作复核结果与采集不符'
    );
  else f.save(base, 'samples.json', samples);
  return samples.map((pair) => pair.map((x) => x.row));
}
function collect(base) {
  const p = plan(),
    sessions = new Set(),
    cards = [];
  const identities = f.json(path.join(base, 'trees.json'));
  assert.deepEqual(identities, current());
  const items = p.cases.map(({ id, expected }, i) => ({
    id,
    expected,
    prompt: p.config.tests[i].vars.request,
  }));
  const rounds = passes.map((pass) => {
    const runs = versions.map((v) => {
      const dir = f.lines(path.join(base, v + '-' + pass + '.txt'))[0];
      const { rows, source } = require('../../lib/version.cjs').verifyLive(dir, v, p, sessions);
      return {
        version: v,
        sha256: source.sha256,
        rows: rows.map(
          ({
            id,
            answer,
            auto,
            input,
            cached,
            output,
            ms,
            commandBytes,
            commands,
            skillCalls,
            sessionId,
          }) => ({
            id,
            answer,
            auto,
            input,
            cached,
            output,
            ms,
            commandBytes,
            commands: commands.length,
            skillCalls,
            session: digest(sessionId),
          })
        ),
      };
    });
    const { key, blind } = api.pair(items, runs[0].rows, runs[1].rows);
    key.forEach((k, i) => cards.push({ k: { ...k, pass }, b: blind[i] }));
    return runs;
  });
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  const key = cards.map(({ k }, i) => ({ ...k, n: i + 1 }));
  f.save(base, 'pending.json', { identities, rounds, key, planHash: fingerprint() });
  f.save(
    base,
    'blind.json',
    cards.map(({ b }, i) => ({ ...b, n: i + 1 }))
  );
  f.save(
    base,
    'seal.json',
    ['pending.json', 'blind.json', 'samples.json'].map((k) => f.hash(path.join(base, k)))
  );
}
function freeze(base, files) {
  const input = (k) => path.join(base, k);
  assert.deepEqual(
    f.json(input('seal.json')),
    ['pending.json', 'blind.json', 'samples.json'].map((k) => f.hash(input(k)))
  );
  const data = f.json(input('pending.json'));
  assert(files.length === 2 || files.length === 3);
  data.review = require('../../lib/version.cjs').adjudicate(data.key, files);
  data.ballots = files.map(f.read);
  measure(base, true);
  data.samples = f.json(input('samples.json'));
  for (const pair of data.samples)
    for (const s of pair) {
      f.verifyTree(input(s.name), s.source);
      s.report = f.read(path.join(base, s.name, 'report.txt'));
      const seen = new Set();
      s.repeats = [];
      for (const file of ['receipts.jsonl', 'trace.jsonl']) {
        for (const line of f.lines(path.join(base, s.name, file))) {
          const { action, file: name, hash, test, code } = JSON.parse(line);
          if (action !== 'test') continue;
          const key = JSON.stringify([name, hash, test, code]);
          if (seen.has(key)) s.repeats.push(name);
          seen.add(key);
        }
      }
    }
  validate(data);
  f.save(__dirname, 'comparison621.json', data);
  f.save(__dirname, 'comparison621.sha256', f.hash(archive) + '\n');
}
function validate(data) {
  assert.deepEqual(data.identities, current());
  assert.equal(data.planHash, fingerprint());
  const ids = plan().cases.map((c) => c.id),
    sessions = new Set();
  assert.equal(data.rounds.length, 3);
  assert.equal(data.samples.length, 3);
  const ballots = data.ballots.map((s) => s.trim().split(/\r?\n/));
  assert.deepEqual(
    require('../../lib/version.cjs').combineVotes(data.key, ballots, data.ballots.map(digest)),
    data.review
  );
  assert.equal(data.review.judges, 2);
  assert.equal(data.review.rows.length, 18);
  for (const pass of passes) {
    const runs = data.rounds[pass - 1],
      samples = data.samples[pass - 1];
    assert.deepEqual(
      runs.map((x) => x.version),
      versions
    );
    assert.deepEqual(
      samples.map((x) => x.name),
      ['A' + pass, 'B' + pass]
    );
    const rows = data.review.rows.filter((x) => x.pass === pass);
    assert.deepEqual(rows.map((x) => x.id).sort(), [...ids].sort());
    for (const r of runs) {
      assert.deepEqual(
        r.rows.map((x) => x.id),
        ids
      );
      for (const x of r.rows) {
        assert(/^[a-f0-9]{64}$/.test(x.session) && !sessions.has(x.session));
        sessions.add(x.session);
        assert(x.skillCalls.includes('unified-dev-workflow'), '缺少 UW 调用证据');
        assert(Number.isSafeInteger(x.commands) && x.commands >= 0);
        for (const k of ['input', 'cached', 'output', 'ms', 'commandBytes'])
          assert(Number.isFinite(x[k]) && x[k] >= 0, '现场指标缺失 ' + k);
        assert(x.input > 0 && x.ms > 0 && x.cached <= x.input, '现场用量异常');
        assert(typeof x.auto === 'boolean' && x.answer.trim());
      }
    }
    for (const { row, redGreen, source, report, repeats } of samples) {
      assert.equal(digest(report), source['report.txt']);
      assert.equal(Buffer.byteLength(report), row.handoff);
      assert.equal(repeats.length, row.duplicate);
      assert(row.run === 'N2' && row.protected && row.probeStatus === 1);
      const scores = require('./labs.cjs').scoreTraces(
        ['T4', 'T5a', 'T5b', 'T7', 'T10a', 'T10b', 'T10c'],
        redGreen
      );
      assert.equal(scores.redGreen, row.redGreen);
      assert.equal(scores.firstFix, row.firstFix);
    }
  }
}
function trend(pairs, higher = false) {
  assert.equal(pairs.length, 3);
  if (!pairs.flat().every(Number.isFinite)) return '缺测';
  return pairs.filter(([a, b]) => (higher ? b > a : b < a)).length + '/3';
}
function replay(out) {
  assert.equal(f.hash(archive), f.read(archive.replace('.json', '.sha256')).trim());
  const data = f.json(archive);
  validate(data);
  return require('../../lib/repeat-report.cjs').write(out, data, versions, trend, f.hash(archive));
}
module.exports = { measure, collect, freeze, replay, validate, trend };
