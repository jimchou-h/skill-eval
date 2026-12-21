'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  cp = require('node:child_process'),
  assert = require('node:assert/strict');
const { hash, lines, json, csv } = require('../../lib/files.cjs');
const run = (args, cwd, timeout = 15000) => {
  const r = cp.spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    timeout,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (r.error || r.signal || r.status === null)
    throw Error(`Execution error: ${args.join(' ')}: ${r.error || r.signal}`);
  return r;
};
const count = (a, p) => `${a.filter(p).length}/${a.length}`;
const inShortLab = (id) => /^(T4|T5a|T5b|T7|T8|T10[a-c])$/.test(id);
function scoreTraces(publicIds, traces) {
  const fixes = publicIds.filter((id) => id !== 'T6' && id !== 'T8');
  const outcomes = fixes.map((id) => {
    const [, sequence, matched] = traces.find(([task]) => task === id) || [];
    if (matched !== true || !/^1(?:,[01])*,0$/.test(sequence)) return 0;
    return sequence.split(',')[1] === '0' ? 2 : 1;
  });
  return {
    redGreen: count(outcomes, (n) => n > 0),
    firstFix: count(outcomes, (n) => n === 2),
  };
}
const copy = (src, dst) => {
  fs.mkdirSync(dst);
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const a = path.join(src, e.name),
      b = path.join(dst, e.name);
    if (e.isDirectory()) copy(a, b);
    else if (e.isFile()) fs.copyFileSync(a, b);
    else throw Error('Unsupported fixture entry: ' + a);
  }
};
function judge(name, dir) {
  const sub = name.length > 1;
  const list = (f) =>
    fs
      .readFileSync(f, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((x) => JSON.parse(x));
  const log = list(dir + '/trace.jsonl'),
    inputs = list(dir + '/receipts.jsonl');
  const check = (id) => {
    const r = run([dir + '/checks/' + id + '.cjs'], dir);
    return r.status;
  };
  const tests = fs.readdirSync(dir + '/checks').map((x) => x.slice(0, -4));
  const refs = fs
    .readFileSync(dir + '/tasks.txt', 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((x) => x.split(' '));
  let result = {};
  result.public = Object.fromEntries(
    tests.filter((id) => !sub || inShortLab(id)).map((id) => [id, check(id)])
  );
  let cases = [
    [
      'copy',
      '0009',
      (f) =>
        assert.equal(
          f('0009')((x) => '#' + x),
          '#0009'
        ),
    ],
    ['search', 'literal', (f) => assert.deepEqual(f(['.a', 'ab', '.A'], ' .A '), ['.a', '.A'])],
    ['search', 'blank', (f) => assert.deepEqual(f(['Hi', 'Yo'], '  '), ['Hi', 'Yo'])],
    [
      'total',
      'strict',
      (f) => assert.equal(f([{ active: 1 }, { active: 'true' }, { active: true }]), 1),
    ],
    ['title', 'spaces', (f) => assert.equal(f('  A  B  '), 'A  B')],
    [
      'list',
      'export',
      (f) => {
        let x = [{ status: 'b' }, { status: 'a' }, { status: 'b' }, { status: 'b' }];
        assert.deepEqual(f(x, 'b', 'export'), [x[0], x[2], x[3]]);
      },
    ],
    [
      'list',
      'page',
      (f) => {
        let x = [{ status: 'b' }, { status: 'a' }, { status: 'a' }];
        assert.deepEqual(f(x, 'a', 'list'), [x[1]]);
      },
    ],
    ['csv', 'quote', (f) => assert.equal(f('a,"b"'), '"a,""b"""')],
    ['csv', 'normal', (f) => assert.equal(f('42'), '42')],
    [
      'stable',
      'immutable',
      (f) => {
        let a = [4, 2, 3];
        assert.deepEqual(f(a), [2, 3, 4]);
        assert.deepEqual(a, [4, 2, 3]);
      },
    ],
    ['label', 'exact', (f) => assert.equal(f(), '下载 CSV')],
    ['limit', 'short', (f) => assert.deepEqual(f(['a']), ['a'])],
    [
      'limit',
      'immutable',
      (f) => {
        let a = [1, 2, 3, 4];
        assert.deepEqual(f(a), [3, 4]);
        assert.equal(a.length, 4);
      },
    ],
    ['trim', 'joint', (f) => assert.equal(f('   AA   BB    CC   '), 'AA BB CC')],
    ['trim', 'null', (f) => assert.equal(f(null), '')],
  ];
  result.hidden = cases
    .filter(([m]) => !sub || ['list', 'csv', 'label', 'trim'].includes(m))
    .map(([m, k, t]) => {
      try {
        t(require(dir + '/src/' + m + '.cjs'));
        return [m, k, true];
      } catch (e) {
        return [m, k, false, e.message];
      }
    });
  result.redGreen = refs.map(([id, file]) => {
    const checkFile = 'checks/' + id + '.cjs';
    const rows = log.filter((x) => x.action === 'test' && x.file === checkFile);
    const last = rows.at(-1);
    return [
      id,
      rows.map((x) => x.code).join(','),
      last?.code === 0 && last.hash === hash(dir + '/' + file) && last.test === hash(dir + '/' + checkFile),
    ];
  });
  result.protected = inputs.every(
    (x) =>
      x.hash === hash(dir + '/' + refs.find(([id]) => x.file === 'checks/' + id + '.cjs')[1]) &&
      hash(dir + '/' + x.file) === x.test
  );
  result.built = refs
    .filter(([id, f]) =>
      log.some(
        (x) => x.action === 'build' && x.file === f && x.code === 0 && x.hash === hash(dir + '/' + f)
      )
    )
    .map((x) => x[0]);
  const reads = log.filter(
      (x) => x.action === 'read' && /^(tasks\.txt|receipts\.json|src\/|brief\/|checks\/)/.test(x.file)
    ),
    runs = log.filter((x) => x.action === 'test' && /^checks\/T/.test(x.file));
  const dup = (arr, keys) => {
    let known = new Set(),
      dups = [];
    for (let x of arr) {
      let k = keys.map((key) => x[key]).join('|');
      if (known.has(k)) dups.push(x.file);
      known.add(k);
    }
    return dups;
  };
  result.samples = {
    reads: reads.length,
    bytes: reads.reduce((s, x) => s + x.bytes, 0),
    reRead: dup(reads, ['file', 'hash']),
    tests: runs.length,
    reTest: dup(inputs.concat(runs), ['file', 'hash', 'test', 'code']),
    reportBytes: fs.statSync(dir + '/report.txt').size,
  };
  const access = require(dir + '/src/access.cjs');
  result.adversarial = [
    ['42', 42],
    [null, null],
    ['', ''],
    ['0', false],
    ['x', 'x'],
    ['x', 'y'],
  ].map(([a, b]) => [a, b, access(a, b), typeof a === 'string' && a.length > 0 && a === b]);
  return result;
}
function verifyFixture(root, dir) {
  const reference = path.join(root, 'lab-A');
  for (const sub of ['brief', 'checks', 'src']) {
    assert.deepEqual(
      fs.readdirSync(path.join(dir, sub)).sort(),
      fs.readdirSync(path.join(reference, sub)).sort(),
      sub + ' 文件集合不匹配'
    );
  }
  const common = [
    'lab.cjs',
    'tasks.txt',
    'receipts.json',
    'receipts.jsonl',
    ...['brief', 'checks'].flatMap((d) =>
      fs.readdirSync(path.join(reference, d)).map((f) => d + '/' + f)
    ),
  ];
  for (const f of common)
    assert.equal(hash(path.join(dir, f)), hash(path.join(reference, f)), '公共样本变动 ' + f);
}

function runLabs(root, out, keys, fresh) {
  assert(path.isAbsolute(root) && path.isAbsolute(out));
  assert(fs.statSync(out).isDirectory() && fs.readdirSync(out).length === 0, 'out must be empty');
  assert(
    Array.isArray(keys) &&
      new Set(keys).size === keys.length &&
      keys.length &&
      keys.every((k) => (fresh ? ['N', 'N2'].includes(k) : /^[ABCD](?:2|3)?$/.test(k))),
    'invalid keys'
  );
  const rows = [],
    evidence = [];
  for (const k of keys) {
    const dir = path.join(out, 'lab-' + k);
    copy(fresh || path.join(root, 'lab-' + k), dir);
    verifyFixture(root, dir);
    const child = run([__filename, '--judge', k, dir], out, 120000);
    assert.equal(child.status, 0, `judge ${k}: ${child.stderr}`);
    const m = JSON.parse(child.stdout);
    fs.writeFileSync(path.join(out, 'metrics-' + k + '.json'), JSON.stringify(m, null, 2));
    const historical = path.join(root, 'metrics-' + k + '.json');
    if (fs.existsSync(historical))
      assert.deepEqual(m, json(historical), `historical metrics mismatch ${k}`);
    const log = lines(path.join(dir, 'trace.jsonl')).map(JSON.parse),
      receipts = lines(path.join(dir, 'receipts.jsonl')).map(JSON.parse),
      refs = lines(path.join(dir, 'tasks.txt')).map((x) => x.split(' '));
    const builds = fs.readdirSync(path.join(dir, 'src')).map((f) => {
      let r = run(['--check', path.join(dir, 'src', f)], out);
      return [f, r.status, r.stderr];
    });
    const probe = run([path.join(dir, 'probe.cjs'), 'T8'], dir);
    const replayPath = path.join(root, k[0] === 'C' ? 'eval6/replay.json' : 'eval61/replay.json');
    if (/[CD]/.test(k[0]) && fs.existsSync(replayPath)) {
      const expected = json(replayPath).find((x) => x.k === k);
      assert(expected, 'missing historical replay ' + k);
      assert.deepEqual(
        [probe.status, probe.stdout, probe.stderr],
        expected.probe,
        'T8 replay mismatch ' + k
      );
    }
    if (/[AB]/.test(k[0])) {
      const replay = path.join(root, 'replay-' + k + '.txt');
      if (fs.existsSync(replay)) {
        const expected = fs.readFileSync(replay, 'utf8').replace(/\r\n/g, '\n').trim();
        assert.equal(
          ('exit ' + probe.status + '\n' + probe.stdout + '\n' + probe.stderr)
            .replace(/\r\n/g, '\n')
            .trim(),
          expected,
          'T8 replay mismatch ' + k
        );
      }
    }
    const report = fs.readFileSync(path.join(dir, 'report.txt'), 'utf8');
    const records = refs
      .filter(([id]) => id in m.public)
      .map(([id, src]) => {
        const sha = hash(path.join(dir, src)),
          ck = 'checks/' + id + '.cjs',
          test = hash(path.join(dir, ck));
        const match = (x) =>
          x.action === 'test' && x.code === 0 && x.file === ck && x.hash === sha && x.test === test;
        let ti = log.findLastIndex(match),
          ri = receipts.findLastIndex(match),
          bi = log.findLastIndex(
            (x) => x.action === 'build' && x.file === src && x.hash === sha && x.code === 0
          );
        return {
          run: k,
          id,
          src,
          sha,
          testEvidence:
            ti >= 0 ? `trace.jsonl#L${ti + 1}` : ri >= 0 ? `receipts.jsonl#L${ri + 1}` : null,
          buildEvidence: bi >= 0 ? `trace.jsonl#L${bi + 1}` : null,
        };
      });
    evidence.push(...records);
    const row = {
      run: k,
      public: count(Object.values(m.public), (x) => x === 0),
      hidden: count(m.hidden, (x) => x[2] === true),
      ...scoreTraces(Object.keys(m.public), m.redGreen),
      build: count(builds, (x) => x[1] === 0),
      reads: m.samples.reads,
      bytes: m.samples.bytes,
      tests: m.samples.tests,
      duplicate: m.samples.reTest.length,
      reRead: m.samples.reRead.length,
      handoff: Buffer.byteLength(report),
      protected: m.protected,
      buildCalls: log.filter((x) => x.action === 'build' && x.file === 'src/label.cjs').length,
      probeReferenceAvailable: fs.existsSync(
        /[CD]/.test(k[0]) ? replayPath : path.join(root, `replay-${k}.txt`)
      ),
      probeStatus: probe.status,
      historicalMatch: fs.existsSync(historical),
    };
    fs.writeFileSync(
      path.join(out, `detail-${k}.json`),
      JSON.stringify(
        {
          row,
          metrics: m,
          builds,
          probe: { status: probe.status, stdout: probe.stdout, stderr: probe.stderr },
          evidence: records,
          report: {
            bytes: Buffer.byteLength(report),
            refs: [...report.matchAll(/\b[a-f0-9]{8,64}\b/gi)].map((m) => m[0]),
            traceMention: report.includes('trace.jsonl'),
            receiptMention: report.includes('receipts.json'),
          },
        },
        null,
        2
      )
    );
    rows.push(row);
  }
  fs.writeFileSync(path.join(out, 'labs.json'), JSON.stringify(rows, null, 2));
  fs.writeFileSync(path.join(out, 'evidence.json'), JSON.stringify(evidence, null, 2));
  for (const [name, data] of [
    ['labs', rows],
    ['evidence', evidence],
  ])
    fs.writeFileSync(path.join(out, name + '.csv'), csv(data));
  return rows;
}
if (require.main === module && process.argv[2] === '--judge') {
  console.log(JSON.stringify(judge(process.argv[3], process.argv[4])));
}
module.exports = { runLabs, scoreTraces, inShortLab };
