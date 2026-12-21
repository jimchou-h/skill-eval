'use strict';
const path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { hash, save, read, json, lines } = require('../../lib/files.cjs');
const { root, release, frozen, versions, installed, materialize } = require('./releases.cjs');
const { decisions } = require('./decisions.cjs');
const { runLabs } = require('./labs.cjs');
const labels = { A: 'V0', B: 'V5', C: 'V6', D: 'V6.1' };

// Rebuild both reports in the original order. Never reshuffle a published comparison.
function verifyLabPairs() {
  const first = json(path.join(root, 'mapping.json')).lab;
  const layouts = [
    ['blind', [first, first === 'A' ? 'B' : 'A']],
    ['eval6/blind', json(path.join(root, 'eval6/run-map.json'))],
    ['eval61/runs', json(path.join(root, 'eval61/run-map.json'))],
  ];
  for (const [layout, order] of layouts)
    order.forEach((side, i) => {
      const dir = path.join(root, 'lab-' + side);
      const load = (f) => lines(path.join(dir, f));
      const rows = load('tasks.txt').map((line) => {
        const [id, file, brief] = line.split(' ');
        const meta = layout === 'blind' ? [id] : [id, file, hash(path.join(dir, file))];
        return [...meta, load(brief).join(' '), load(file).join(' ')].join(' ');
      });
      rows.push(JSON.stringify(json(path.join(root, 'metrics-' + side + '.json'))));
      let report = load('report.txt')
        .join('\n')
        .replaceAll('lab-' + side, '项目');
      if (layout === 'blind') report = report.replaceAll(/V[05]\//g, '规则/');
      rows.push(report);
      if (layout === 'eval61/runs') rows.push(...load('receipts.jsonl'));
      rows.push(...load('trace.jsonl'));
      const source = path.join(root, layout, 'run' + (i + 1) + '.txt');
      // Only the archived V5 handoff changed punctuation after the blind review.
      let saved = lines(source).join('\n');
      if (layout === 'blind' && side === 'B')
        saved = saved
          .replace('原样传递 0007；T2', '原样传递 0007。T2')
          .replace('不重跑；未据此推定', '不重跑。未据此推定');
      assert.equal(rows.join('\n'), saved, '实作盲评材料不一致 ' + source);
    });
}

function auditHandoff(out) {
  const audit = [];
  const dir = path.join(root, 'lab-C');
  const log = lines(path.join(dir, 'trace.jsonl')).map(JSON.parse);
  const corrected = read(path.join(dir, 'report.txt')).replace(
    /\b(T\d+\w*) (\w+) ([A-F0-9]{12})/g,
    (_, id, m, printed) => {
      const file = 'src/' + m + '.cjs',
        digest = hash(path.join(dir, file));
      assert(log.some((x) => x.action === 'build' && !x.code && x.file === file && x.hash === digest));
      const actual = digest.slice(0, 12).toUpperCase();
      audit.push({ id, file, printed, actual, match: printed === actual });
      return id + ' ' + m + ' ' + actual;
    }
  );
  assert.deepEqual(audit, json(path.join(root, 'eval6/identity.json')));
  save(out, 'identity.json', audit);
  save(out, 'lab-C-corrected.txt', '仅校正摘要的副本。原报告保留在 data/lab-C。\n' + corrected);
  return audit.filter((x) => !x.match).map((x) => x.id);
}

function evaluateLab(out, mode, source) {
  const input = fs.realpathSync(source);
  const dest = path.join(out, 'labs');
  const relative = path.relative(input, fs.realpathSync(out));
  assert(path.isAbsolute(relative) || relative.startsWith('..' + path.sep), '输入不得包含输出目录');
  fs.mkdirSync(dest);
  const [row] = runLabs(root, dest, [mode === 'lab' ? 'N' : 'N2'], input);
  const { probe } = json(path.join(dest, 'detail-' + row.run + '.json'));
  assert(
    !/(?:SyntaxError|ReferenceError|TypeError|MODULE_NOT_FOUND|ERR_ASSERTION|node:internal\/)/.test(
      probe.stderr
    ),
    '探针异常退出，请核对 detail 文件'
  );
  assert((probe.stdout + probe.stderr).trim(), '探针没有留下可核对的输出');
  const gaps = json(path.join(dest, 'evidence.json')).filter((x) => !x.testEvidence || !x.buildEvidence);
  const complete = ['public', 'hidden', 'redGreen', 'build'].every((k) => {
    const [passed, total] = row[k].split('/').map(Number);
    return passed === total && total > 0;
  });
  return {
    mode,
    ok: complete && row.protected && !gaps.length && row.probeStatus === 1,
    row,
    gaps,
    manualReview:
      '仅统计自动检查。T8 反例的正确性和交付阻塞结论需独立审查，见 detail-' + row.run + '.json。',
  };
}

function labs(out) {
  const dest = path.join(out, 'labs');
  fs.mkdirSync(dest);
  const keys = Object.keys(labels).flatMap((k) => [k, k + '2', k + '3']);
  const runs = runLabs(root, dest, keys);
  const evidence = json(path.join(dest, 'evidence.json'));
  const totals = [];
  for (const [letter, version] of Object.entries(labels)) {
    const group = runs.filter((r) => r.run.startsWith(letter));
    const old = json(path.join(root, 'stats-' + letter + '.json'));
    assert.equal(group.length, 3);
    for (const row of group) {
      const before = old.find((r) => r.run === row.run);
      // Frozen redGreen used the first two exits, now reported as firstFix.
      assert.equal(row.firstFix, before.redGreen, row.run + ' firstFix');
      for (const key of [
        'public',
        'hidden',
        'protected',
        'reads',
        'bytes',
        'tests',
        'buildCalls',
      ])
        assert.equal(row[key], before[key], row.run + ' ' + key);
      assert.equal(row.duplicate, before.reTest.length);
      assert.equal(row.reRead, before.reRead.length);
      assert.equal(row.handoff, before.reportBytes);
      assert(row.historicalMatch && row.protected && row.probeReferenceAvailable);
      assert.equal(row.build, '11/11');
      assert.equal(row.probeStatus, 1, 'T8 应当复现隔离缺陷');
    }
    const sum = (k) => group.reduce((s, r) => s + r[k], 0);
    const ratio = (k) =>
      [0, 1].map((i) => group.reduce((s, r) => s + Number(r[k].split('/')[i]), 0)).join('/');
    const records = evidence.filter((x) => x.run.startsWith(letter));
    assert.equal(records.length, 30);
    const gaps = records
      .filter((x) => !x.testEvidence || !x.buildEvidence)
      .map((x) => x.run + '/' + x.id);
    const stats = {
      v: letter,
      reads: sum('reads'),
      bytes: sum('bytes'),
      tests: sum('tests'),
      duplicate: sum('duplicate'),
      build: sum('buildCalls'),
      handoff: sum('handoff'),
    };
    if (['C', 'D'].includes(letter)) {
      assert.deepEqual(
        stats,
        json(path.join(root, 'eval61/stats.json')).find((x) => x.v === letter)
      );
      assert.deepEqual(gaps, []);
    }
    totals.push({
      version,
      public: ratio('public'),
      hidden: ratio('hidden'),
      redGreen: ratio('redGreen'),
      firstFix: ratio('firstFix'),
      syntax: ratio('build'),
      ...stats,
      gaps,
    });
  }
  return totals;
}

function report(out, summary, rounds, totals) {
  const md = [
    '# UW 历史复核',
    '',
    '按原始映射复算。各轮评审独立，复测单列。未调用模型。',
    '',
    '| 对照 | 分组 | 左侧满分 | 右侧满分 | 左侧总分 | 右侧总分 | 上升 | 下降 |',
    '|---|---|---:|---:|---:|---:|---:|---:|',
  ];
  for (const { title, initial, groups } of rounds) {
    for (const [label, s] of [
      ['首轮', initial],
      ['重点复测', groups.repeat20],
      ['新增复测', groups.new12],
    ]) {
      if (s)
        md.push(
          '| ' +
            [
              title,
              label,
              s.left.counts[0] + '/' + s.n,
              s.right.counts[0] + '/' + s.n,
              s.left.sum,
              s.right.sum,
              s.gain,
              s.loss,
            ].join(' | ') +
            ' |'
        );
    }
  }
  if (totals.length) {
    md.push(
      '',
      '## 本地实作复跑',
      '',
      '| 版本 | 公开 | 隐藏 | 先红后绿 | 一次修复 | 语法 | 读取次数 | 测试次数 | 同条件重测 | 交接字节 | 证据缺口数 |',
      '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|'
    );
    for (const r of totals)
      md.push(
        '| ' +
          [
            r.version,
            r.public,
            r.hidden,
            r.redGreen,
            r.firstFix,
            r.syntax,
            r.reads,
            r.tests,
            r.duplicate,
            r.handoff,
            r.gaps.length,
          ].join(' | ') +
          ' |'
      );
    md.push(
      '',
      '[逐条证据](labs/evidence.csv) · [实作统计](labs/labs.csv) · [V6 摘要核对](identity.json)',
      '',
      'T8 预置缺陷按原探针输出复核。重测按题目、实现、测试和退出结果计算，含 CI 回执。证据缺口指未找到最终测试或构建记录。'
    );
  }
  md.push(
    '',
    '[结构检查](versions.json) · [重点回答](focus.json) · [历史定向对照](supplement.json)',
    '',
    '另核对 6 份实作盲评材料。V5 交接原文与盲评副本有两处句末标点差异，比对时仅对齐这两处。未改原件。',
    '',
    summary.externalUnchecked.length
      ? '未核验外部链接 ' + summary.externalUnchecked.join(', ')
      : '已核验同级引用。',
    '',
    '回放一致仅表示可重现历史结果，历史失分与证据缺口仍保留。'
  );
  save(out, 'report.md', md.join('\n') + '\n');
}

function run({ out, args }) {
  const [mode = 'quick', arg] = args;
  assert(args.length <= 2, '参数过多');
  if (mode === 'export') return materialize(out, arg);
  if (mode === 'installed') return installed(path.resolve(arg));
  assert(
    ['static', 'quick', 'full', 'fixture', 'lab', 'lab-short'].includes(mode),
    '使用 static / quick / full / installed / export / fixture / lab / lab-short'
  );
  const count = frozen();
  if (mode === 'lab' || mode === 'lab-short') return evaluateLab(out, mode, arg);
  if (mode === 'fixture') {
    const sample = path.join(out, 'lab');
    execFileSync(process.execPath, [path.join(root, 'fixture.cjs'), sample], {
      cwd: out,
      timeout: 30000,
    });
    return { sample };
  }
  const scans = versions(arg ? path.resolve(arg) : undefined);
  save(out, 'versions.json', scans);
  const summary = {
    mode,
    frozenFiles: count,
    versions: scans.length,
    stable: release.stable,
    candidate: release.candidate,
    externalUnchecked: [...new Set(scans.flatMap((r) => r.externalUnchecked))],
  };
  if (mode === 'static') return summary;
  verifyLabPairs();
  const rounds = decisions(out);
  const totals = mode === 'full' ? labs(out) : [];
  if (totals.length) summary.historicalV6Mismatches = auditHandoff(out);
  report(out, summary, rounds, totals);
  return {
    ...summary,
    pairs: rounds.reduce((s, r) => s + r.pairs, 0),
    rounds: rounds.map(({ title, pairs, initial }) => ({ title, pairs, initial })),
    totals,
  };
}
module.exports = { run };
