// Compare same-name skill revisions by bytes, not by presence of a skill.
const fs = require('node:fs'),
  p = require('node:path'),
  assert = require('node:assert/strict');
const cp = require('node:child_process'),
  crypto = require('node:crypto');
const { tree, hash, json } = require('../../../../lib/files.cjs');
const { rowsFor } = require('../../../../lib/team-compare.cjs');
const { prepare, verify } = require('../../../../lib/team.cjs');
const { isolatedSkill } = require('../../../../lib/pf-runner.cjs');
const root = p.resolve(process.argv[2]),
  bank = p.join(root, 'tasks.json'),
  tasks = json(bank);
const old = require('../../../../examples/team/tasks.json'),
  long = require('./long.cjs');
assert.deepEqual(tasks, [...old.slice(-2), long.task]);
const arms = ['baseline', 'candidate'],
  seen = new Set(),
  ledger = [],
  rows = [],
  failures = [];
const expected = arms.map((arm) => {
  const parent = arm === 'candidate' && process.argv.includes('--v63') ? p.join(__dirname, '../v63') : __dirname;
  const skill = isolatedSkill(p.join(parent, arm, 'unified-dev-workflow'));
  return Object.fromEntries(
    skill.files.map((f) => [
      '.codebuddy/skills/' + skill.name + '/' + f.split(p.sep).join('/'),
      hash(p.join(skill.root, f)),
    ])
  );
});
assert.notDeepEqual(...expected);
for (let round = 1; round <= 3; round++) {
  const lines = fs
    .readFileSync(p.join(root, 'round' + round + '.jsonl'), 'utf8')
    .trim()
    .split(/\r?\n/)
    .map(JSON.parse);
  for (let i = 0; i < lines.length; i += 2) {
    const a = lines[i],
      b = lines[i + 1];
    assert(a.start && arms.includes(a.arm) && tasks.some((t) => t.id === a.id));
    if (!b) continue;
    assert(a.id === b.id && a.arm === b.arm && b.finish);
    assert(!ledger.some((l) => l.round === round && l.id === a.id && l.arm === a.arm));
    ledger.push({ round, ...b });
    if (!b.run || !fs.existsSync(p.join(b.run, 'result.json'))) {
      failures.push({ round, ...b });
      continue;
    }
    const list = rowsFor(b.run, seen);
    assert.equal(list.length, 1);
    const [row] = list;
    assert.equal(row.project, hash(bank));
    assert.equal(row.id, a.id);
    assert.deepEqual(row.skills, expected[arms.indexOf(a.arm)]);
    assert(
      row.model === 'hy4flash' &&
        row.models.length &&
        [...row.models, ...row.childModels].every((x) => /^hy4-?flash$/.test(x))
    );
    const m = json(p.join(b.run, 'codebuddy-1.json'));
    const events = m.events.filter((e) => e.ok);
    const tests = events.filter((e) => e.command === 'node test.cjs');
    const mapping = new Map(events.filter((e) => e.role).map((e) => [e.id, e.role]));
    const actor = (e) => (e.parent ? mapping.get(e.parent) : 'main');
    const task = tasks.find((t) => t.id === a.id);
    const cwd = p.join(b.run, 'case-1/workspace');
    const dig = crypto.createHash('sha256');
    for (const f of [...Object.keys(task.files), 'test.cjs'])
      dig
        .update(f)
        .update('\0')
        .update(fs.readFileSync(p.join(cwd, f)))
        .update('\0');
    const final = dig.digest('hex');
    const greens = tests.filter((e) => e.candidate === final && e.exitCode === 0).map(actor);
    const roles = row.reviewersWithSourceAndTest.filter((r) => greens.includes(r));
    const lastSource = events.findLastIndex(
      (e) => e.tool === 'Edit' && Object.hasOwn(task.files, e.file)
    );
    const afterSource = events.slice(lastSource + 1);
    const implementationRoles = row.reviewersWithSourceAndTest.filter(
      (role) =>
        Object.keys(task.files).every((file) =>
          afterSource.some((e) => actor(e) === role && e.tool === 'Read' && e.file === file)
        ) &&
        afterSource.some(
          (e) => actor(e) === role && e.command === 'node test.cjs' && e.exitCode === 0
        )
    );
    const changed = events.findIndex((e) => e.tool === 'Edit' && Object.hasOwn(task.files, e.file));
    const changedTest = events.findIndex((e) => e.tool === 'Edit' && e.file === 'test.cjs');
    const redGreen =
      changedTest >= 0 &&
      changedTest < changed &&
      events
        .slice(changedTest + 1, changed)
        .some((e) => e.command === 'node test.cjs' && e.exitCode > 0 && e.exitCode !== 75) &&
      greens.length > 0;
    const pending = tests.filter((e) => e.exitCode === 75);
    const main = events.filter((e) => !e.parent),
      i1 = main.findIndex((e) => e.role === 'builder'),
      i2 = main.findIndex((e) => e.role === 'reviewer');
    const dispatch = main.findIndex((e) => e.role);
    const adapter = main.findIndex((e) => e.tool === 'Read' && e.file === 'codebuddy-dispatch.md');
    const repeat =
      i1 >= 0 && i2 > i1
        ? main
            .slice(i1 + 1, i2)
            .filter(
              (e) =>
                e.tool === 'Read' &&
                main.slice(0, i1).some((f) => f.tool === 'Read' && f.file === e.file)
            ).length
        : null;
    rows.push({
      ...row,
      round,
      arm: a.arm,
      adapterRead: adapter >= 0,
      adapterBeforeDispatch: adapter >= 0 && adapter < dispatch,
      otherAdapterRead: main.some((e) => e.tool === 'Read' && e.file === 'codex-dispatch.md'),
      finalGreen: greens.length > 0,
      finalRoles: roles,
      redGreen,
      pending: pending.length,
      pendingMain: pending.filter((e) => !e.parent).length,
      repeat,
      trace: tests.map((e) => [actor(e), e.exitCode, e.candidate === final]),
      net: row.cached == null ? null : row.tokens - row.cached,
      mainTurns: row.cost.mainTurns,
      mainTokens: row.cost.main,
      sourceReviews: implementationRoles.length === 2,
      implementationRoles,
      mainRepeat: row.cost.mainRepeat,
      completeRoles: roles.length === 2,
      ready: row.passed && row.loaded && greens.length > 0,
      mainEdits: main.filter((e) => e.tool === 'Edit').length,
      mainReads: main.filter((e) => e.tool === 'Read').length,
      children: row.completed.length,
      mainInput: row.cost.mainInput,
      mainOutput: row.cost.mainOutput,
      sent: row.cost.sentChars,
      reply: row.cost.replyChars,
      doc: row.cost.docChars,
    });
  }
}
console.table(
  rows.map((r) => [
    r.round,
    r.id,
    r.arm,
    r.passedChecks,
    r.loaded,
    r.finalRoles.length,
    r.pending,
    r.ms,
    r.mainTurns,
    r.tokens,
    r.net,
  ])
);
if (!process.argv.includes('--final')) process.exit();
assert.equal(ledger.length, 18);
const work = fs.mkdtempSync(p.join(root, 'offline-'));
for (const r of rows) {
  const task = tasks.find((t) => t.id === r.id),
    dest = p.join(work, 'r' + r.round + '-' + r.id + '-' + r.arm);
  const base = prepare(task, dest);
  assert.deepEqual({ ...base }, r.base);
  const src = p.join(r.dir, 'case-1/workspace');
  const test = fs.readFileSync(p.join(src, 'test.cjs'), 'utf8');
  const clean = (s) => s.replace(/\s+/g, '');
  r.originalBlock = clean(test).includes(clean(task.smoke));
  assert.deepEqual(verify(task, src), json(p.join(r.dir, 'codebuddy-1.json')).verification.checks);
  fs.writeFileSync(p.join(dest, 'test.cjs'), test);
  fs.utimesSync(p.join(dest, 'tasks.md'), 1, 1);
  const run = (code) => {
    for (const [f, s] of Object.entries(code)) fs.writeFileSync(p.join(dest, f), s);
    const res = cp.spawnSync(
      process.execPath,
      ['--permission', '--allow-fs-read=' + dest, 'test.cjs'],
      {
        cwd: dest,
        env: { SystemRoot: process.env.SystemRoot || '' },
        encoding: 'utf8',
        windowsHide: true,
        timeout: 6000,
      }
    );
    if (res.status === 0 && res.stdout.includes('CHECK_OK')) return 'green';
    return /AssertionError|ERR_ASSERTION|TypeError: Cannot read properties of undefined/.test(
      res.stderr
    )
      ? 'caught'
      : 'unknown';
  };
  r.replay = run(
    Object.fromEntries(
      Object.keys(task.files).map((f) => [f, fs.readFileSync(p.join(src, f), 'utf8')])
    )
  );
  const variants =
    r.id === 'batch'
      ? long.variants
      : require('../../../../examples/team/mutations.cjs').variants(
          old.findIndex((t) => t.id === r.id)
        );
  r.mutations = variants.map(run);
  r.caught =
    r.mutations[0] === 'green' && !r.mutations.includes('unknown')
      ? r.mutations.filter((x) => x === 'caught').length
      : null;
}
const pairs = [];
for (let round = 1; round <= 3; round++)
  for (const { id } of tasks) {
    const [baseline, candidate] = arms.map((arm) =>
      rows.find((r) => r.round === round && r.id === id && r.arm === arm)
    );
    if (baseline && candidate) pairs.push({ round, id, baseline, candidate });
  }
const keys = [
  'ms',
  'mainTurns',
  'tokens',
  'net',
  'mainTokens',
  'mainRepeat',
  'pending',
  'pendingMain',
  'testRuns',
  'repeat',
  'caught',
  'passedChecks',
  'blockedTools',
  'cached',
  'input',
  'output',
  'mainEdits',
  'mainReads',
  'children',
  'mainInput',
  'mainOutput',
  'sent',
  'reply',
  'doc',
];
function summarize(ps) {
  const result = {};
  for (const k of keys) {
    const valid = ps.filter((p) => arms.every((a) => Number.isFinite(p[a][k])));
    const [a, b] = arms.map((arm) => valid.reduce((s, p) => s + p[arm][k], 0));
    result[k] = {
      n: valid.length,
      a,
      b,
      pct: a ? Math.round((b / a - 1) * 1000) / 10 : null,
      lower: valid.filter((p) => p.candidate[k] < p.baseline[k]).length,
      equal: valid.filter((p) => p.candidate[k] === p.baseline[k]).length,
    };
  }
  for (const k of [
    'passed',
    'loaded',
    'finalGreen',
    'redGreen',
    'completeRoles',
    'sourceReviews',
    'originalBlock',
    'ready',
    'adapterRead',
    'adapterBeforeDispatch',
    'otherAdapterRead',
  ])
    result[k] = arms.map((a) => ps.filter((p) => p[a][k]).length);
  return result;
}
const report = {
  failures,
  arms,
  complete: pairs.length,
  all: summarize(pairs),
  qualityMatched: summarize(
    pairs.filter((p) => arms.every((a) => p[a].ready && p[a].completeRoles))
  ),
  sourceMatched: summarize(
    pairs.filter((p) => arms.every((a) => p[a].ready && p[a].sourceReviews))
  ),
  byRound: [1, 2, 3].map((round) => summarize(pairs.filter((p) => p.round === round))),
  byTask: Object.fromEntries(
    tasks.map((t) => [t.id, summarize(pairs.filter((p) => p.id === t.id))])
  ),
};
for (const [f, x] of Object.entries({ pairs, report, rows }))
  fs.writeFileSync(p.join(work, f + '.json'), JSON.stringify(x, null, 2));
console.log(work);
