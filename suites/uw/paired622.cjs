'use strict';
const assert = require('node:assert/strict'),
  path = require('node:path'),
  fs = require('node:fs');
const f = require('../../lib/files.cjs'),
  review = require('./review622.cjs'),
  cost = require('./collect622.cjs'),
  delivery = require('../../lib/delivery.cjs');
const archive = path.join(__dirname, 'comparison622.json');
const sides = ['A', 'B'],
  rounds = [1, 2, 3];
function complete(row, gaps) {
  return (
    row.public === '8/8' &&
    row.hidden === '7/7' &&
    row.redGreen === '7/7' &&
    row.build === '11/11' &&
    row.protected === true &&
    row.probeStatus === 1 &&
    !gaps.length
  );
}
// Run only against local trusted fixtures, never execute the archived evidence.
function measure(root, verifyOnly = false) {
  const dir = fs.mkdtempSync(path.join(root, 'checks-'));
  const labs = sides.map((side) =>
    rounds.map((n) => {
      const id = side + n,
        src = path.resolve(root, 'real', id),
        out = path.resolve(dir, id);
      fs.mkdirSync(out);
      const source = f.tree(src);
      const { row, gaps, ok } = require('./index.cjs').run({ out, args: ['lab-short', src] });
      f.verifyTree(src, source);
      const startMs = fs.statSync(path.join(src, 'start')).mtimeMs,
        endMs = fs.statSync(path.join(src, 'finish')).mtimeMs;
      assert(endMs > startMs);
      const detail = f.json(path.join(out, 'labs/detail-N2.json'));
      const report = f.read(path.join(src, 'report.txt'));
      assert.equal(ok, complete(row, gaps));
      const base = {
        id,
        row,
        gaps,
        source,
        report,
        startMs,
        endMs,
        traces: detail.metrics.redGreen,
        duplicates: detail.metrics.samples.reTest,
        probe: detail.probe,
      };
      if (!verifyOnly) return base;
      const files = Object.fromEntries(
        Object.keys(source).map((k) => [k, fs.readFileSync(path.join(src, k), 'utf8')])
      );
      return { ...base, files, detail };
    })
  );
  if (verifyOnly) {
    const recorded = f.json(path.join(root, 'labs.json'));
    assert.deepEqual(
      JSON.parse(JSON.stringify(labs.map((side) => side.map(({ files, detail, ...l }) => l)))),
      recorded,
      '实作复算与原记录不符'
    );
    return labs;
  }
  f.save(root, 'labs.json', labs);
  return labs
    .flat()
    .map(({ id, row, startMs, endMs, gaps }) => [
      id,
      row.public,
      row.hidden,
      row.redGreen,
      row.firstFix,
      row.duplicate,
      row.handoff,
      Math.round(endMs - startMs),
      gaps.length,
    ]);
}
function collectCost(root, cohort = 'contract') {
  return sides.map((s) =>
    rounds.map((n) => {
      const dir = path.join(root, cohort + '-' + s + n),
        w = f.json(path.join(dir, 'work.json'));
      for (const role of ['supervisor', 'executor']) {
        const file = path.join(dir, role + '.jsonl'),
          events = f.lines(file).map((x) => JSON.parse(x));
        assert(!events.some((e) => e.item?.type === 'command_execution'));
        assert.deepEqual(cost.parse(events), w[role]);
        const u = w[role].usage;
        u.session = review.hash(u.session);
        u.id = u.session + '/1';
        w[role].sha256 = f.hash(file);
      }
      return w;
    })
  );
}
function metrics(costs, sessions = new Set()) {
  assert.equal(costs.length, 2);
  return costs.map((side, i) => {
    assert.equal(side.length, 3);
    const attempts = side.map((w, j) => {
      assert.equal(w.name, sides[i] + (j + 1));
      assert.equal(w.version, review.versions[i]);
      assert.equal(w.accepted, cost.accept(w.executor.answer));
      const usage = [w.supervisor.usage, w.executor.usage];
      for (const u of usage) {
        assert(!sessions.has(u.session) && u.id === u.session + '/1');
        sessions.add(u.session);
      }
      return {
        id: w.name,
        startMs: w.startMs,
        endMs: w.endMs,
        accepted: w.accepted,
        rework: 0,
        known: 0,
        missed: 0,
        sessions: usage.map((x) => x.session),
        usage,
        usageComplete: true,
      };
    });
    return { attempts, summary: delivery.summarize(attempts) };
  });
}
function checkLab(l) {
  const { row, detail, files, source, gaps } = l;
  assert.equal(l.report, files['report.txt']);
  assert.equal(l.probe.status === 1 ? !!(l.probe.stdout + l.probe.stderr).trim() : true, true);
  const ratio = (items, ok) => items.filter(ok).length + '/' + items.length;
  assert.deepEqual(
    { ...source },
    Object.fromEntries(Object.entries(files).map(([k, v]) => [k, review.hash(v)]))
  );
  assert.deepEqual(row, detail.row);
  const m = detail.metrics;
  assert.equal(
    row.public,
    ratio(Object.values(m.public), (x) => x === 0)
  );
  assert.equal(
    row.hidden,
    ratio(m.hidden, (x) => x[2] === true)
  );
  assert.equal(
    row.build,
    ratio(detail.builds, (x) => x[1] === 0)
  );
  assert.equal(row.protected, m.protected);
  assert.deepEqual(l.duplicates, m.samples.reTest);
  assert.deepEqual(l.traces, m.redGreen);
  assert.deepEqual(l.probe, detail.probe);
  assert.deepEqual(detail.evidence.map((e) => e.id).sort(), Object.keys(m.public).sort());
  assert.deepEqual(
    gaps,
    detail.evidence.filter((e) => !e.testEvidence || !e.buildEvidence)
  );
  for (const e of detail.evidence) {
    assert.equal(source[e.src], e.sha);
    for (const [ref, type] of [
      [e.testEvidence, 'test'],
      [e.buildEvidence, 'build'],
    ]) {
      if (!ref) continue;
      const [file, n] = ref.split('#L');
      const entry = JSON.parse(files[file].split(/\r?\n/)[+n - 1]);
      assert.equal(entry.action, type);
      assert.equal(entry.hash, e.sha);
      assert.equal(entry.code, 0);
      assert.equal(entry.file, type === 'test' ? 'checks/' + e.id + '.cjs' : e.src);
      if (type === 'test') assert.equal(entry.test, source[entry.file]);
    }
  }
}
function verify(data) {
  const identities = review.versions.map((v) => ({
    ...f.tree(require('./paired62.cjs').pathFor(v)),
  }));
  assert.deepEqual(data.identities, identities);
  assert.equal(data.ruleHash, f.hash(path.join(__dirname, 'p3.cjs')));
  const batch = review.verify(data.batch, 'batch'),
    field = review.verify(data.field, 'field');
  const sessions = new Set(data.field.rounds.flat(2).map((x) => x.session));
  const costs = metrics(data.costs, sessions),
    pilot = metrics(data.pilot, sessions);
  assert.equal(data.task, cost.task);
  assert.equal(data.contract, cost.contract);
  const ids = batch.rows
    .filter(
      (r) =>
        r.right < 2 ||
        require('./p3.cjs').assess(
          r.id,
          data.batch.rounds[0][1].find((x) => x.id === r.id).answer
        ) === 'fail'
    )
    .map((r) => r.id);
  assert.deepEqual(data.impact.map((r) => r.id).sort(), ids.sort());
  assert(
    data.impact.every((r) => ['critical', 'review', 'observe'].includes(r.level) && r.why.trim())
  );
  assert.equal(data.labs.length, 2);
  for (const [i, side] of data.labs.entries()) {
    assert.equal(side.length, 3);
    for (const [j, lab] of side.entries()) {
      checkLab(lab);
      const { row, report, source, probe, traces, duplicates } = lab;
      assert.equal(lab.id, sides[i] + (j + 1));
      assert(lab.endMs > lab.startMs);
      assert.equal(review.hash(report), source['report.txt']);
      assert.equal(Buffer.byteLength(report), row.handoff);
      assert.equal(probe.status, row.probeStatus);
      assert.equal(duplicates.length, row.duplicate);
      const scores = require('./labs.cjs').scoreTraces(
        ['T4', 'T5a', 'T5b', 'T7', 'T10a', 'T10b', 'T10c'],
        traces
      );
      assert.equal(scores.redGreen, row.redGreen);
      assert.equal(scores.firstFix, row.firstFix);
    }
  }
  return { batch, field, costs, pilot };
}
function freeze(root) {
  const data = {
    identities: ['baseline', 'candidate'].map((k) => f.json(path.join(root, k + '.json'))),
    ruleHash: f.hash(path.join(__dirname, 'p3.cjs')),
    batch: review.lock(root, 'batch'),
    field: review.lock(root, 'field'),
    costs: collectCost(root),
    pilot: collectCost(root, 'cost'),
    task: cost.task,
    contract: cost.contract,
    labs: measure(root, true),
    impact: f.json(path.join(root, 'impact-reviewed.json')),
  };
  for (const lab of data.labs.flat()) f.verifyTree(path.join(root, 'real', lab.id), lab.source);
  verify(data);
  f.save(__dirname, 'comparison622.json', data);
  f.save(__dirname, 'comparison622.sha256', f.hash(archive) + '\n');
}
function verifyEvidence(data, evidence) {
  assert.equal(evidence.archive, f.hash(archive));
  assert.equal(Object.keys(evidence.events).length, 24);
  for (const w of [...data.costs.flat(), ...data.pilot.flat()]) {
    for (const role of ['supervisor', 'executor']) {
      const { sha256, ...expected } = w[role];
      const events = evidence.events[sha256];
      assert(events.every((e) => !e.item || e.item.type === 'agent_message'));
      assert.deepEqual(cost.parse(events), expected);
    }
  }
  assert.deepEqual(
    evidence.checked,
    data.labs.flat().map((l) => ({
      id: l.id,
      report: l.source['report.txt'],
      probe: l.source['probe.cjs'],
      blocked: true,
      independentRecheck: true,
    })),
    'T8 独立阻塞判断或复验职责尚未确认'
  );
}
function replay(out) {
  assert.equal(f.hash(archive), f.read(path.join(__dirname, 'comparison622.sha256')).trim());
  const data = f.json(archive);
  const evidence = f.json(path.join(__dirname, 'evidence622.json'));
  verifyEvidence(data, evidence);
  f.save(out, 'evidence.json', evidence);
  return require('./report622.cjs').write(out, data, verify(data), complete, f.hash(archive));
}
module.exports = {
  complete,
  measure,
  collectCost,
  metrics,
  verify,
  verifyEvidence,
  freeze,
  replay,
};
