'use strict';
const { save, csv } = require('./files.cjs');
const { usage } = require('./version-report.cjs');
const { gate } = require('./gate.cjs');
const metrics = [
  ['score', '语义分 / 12', true],
  ['full', '满分 / 6', true],
  ['passed', '自动通过 / 6', true],
  ['input', '输入 token'],
  ['uncached', '未缓存输入 token'],
  ['output', '输出 token'],
  ['commands', '现场命令数'],
  ['commandBytes', '命令输出 B'],
  ['handoff', '交接 B'],
  ['bytes', '实作读取 B'],
  ['duplicate', '同条件重测'],
  ['meanMs', '平均延迟 ms'],
  ['medianMs', '中位延迟 ms'],
];
function write(out, data, versions, trend, archiveHash) {
  const { rounds, samples, review } = data;
  const decisions = [],
    reasons = [];
  const byRound = rounds.map((runs, i) => {
    const name = '第' + (i + 1) + '轮',
      rows = review.rows.filter((x) => x.pass === i + 1);
    let conflicts = 0;
    const labs = samples[i].map(({ row, gaps }) => ({ ...row, syntax: row.build, gaps }));
    const pair = runs.map((run, j) => {
      let score = 0,
        full = 0;
      const times = run.rows.map((x) => x.ms).sort((a, b) => a - b);
      for (const { id, auto, ms, input, cached, output, commandBytes, commands } of run.rows) {
        const r = rows.find((x) => x.id === id),
          points = j ? r.right : r.left;
        score += points;
        full += Number(points === 2);
        const conflict = auto !== (points === 2);
        conflicts += Number(conflict);
        decisions.push({
          round: i + 1,
          id,
          version: run.version,
          position: r.first === j ? '甲' : '乙',
          points,
          auto,
          conflict,
          ms,
          input,
          cached,
          output,
          commandBytes,
          commands,
          why: r.why,
        });
      }
      return {
        version: run.version,
        score,
        full,
        ...usage(run),
        commands: run.rows.reduce((sum, x) => sum + x.commands, 0),
        medianMs: times.every(Number.isFinite) ? (times[2] + times[3]) / 2 : null,
        ...labs[j],
      };
    });
    const g = gate({
      groups: [{ name, rows }],
      labs,
      live: { pending: false, errors: 0, conflicts },
    });
    for (const r of g.reasons)
      reasons.push({
        ...r,
        message: r.message.startsWith(name) ? r.message : name + ' ' + r.message,
      });
    return { name, pair, conflicts, status: g.status };
  });
  const status =
    ['BLOCK', 'REVIEW'].find((level) => reasons.some((r) => r.level === level)) || 'PASS';
  const decision = { status, reasons };
  const fmt = (x) => x ?? '缺测';
  const table = metrics.map(([key, label, higher]) => {
    const pairs = byRound.map(({ pair }) => pair.map((x) => x[key]));
    const wins = trend(pairs, higher);
    const losses = trend(pairs, !higher);
    const nonLoss = losses === '缺测' ? '缺测' : 3 - parseInt(losses, 10) + '/3';
    const mean = [0, 1].map((j) => pairs.reduce((s, p) => s + p[j], 0) / 3);
    const delta =
      wins === '缺测' || !mean[0] ? '—' : ((mean[1] / mean[0] - 1) * 100).toFixed(1) + '%';
    return (
      '| ' +
      [label, ...pairs.map((p) => p.map(fmt).join(' → ')), delta, wins, nonLoss, losses].join(
        ' | '
      ) +
      ' |'
    );
  });
  const lines = [
    '# UW ' + versions.join(' → ') + ' 三轮对比',
    '',
    'P2 门禁 **' +
      status +
      '**。每轮独立判定，轮间不抵消。甲乙随机、轮次打散，两位评审对整对分数的一致率为 ' +
      (100 * review.agreement).toFixed(1) +
      '%，另行裁决 ' +
      review.disputed.length +
      ' 对。',
    '',
    '## 逐轮结果',
    '',
    '每格为旧版 → 新版。变化按三轮均值计算。仅三轮均严格改善记为样本内稳定改善，持平不计胜。前 3 行越高越好，其余越低越好。',
    '',
    '| 指标 | 第 1 轮 | 第 2 轮 | 第 3 轮 | 变化 | 改善 | 非劣 | 退步 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...table,
    '',
    '## 质量与门禁',
    '',
    '| 题号 | 第 1 轮 | 第 2 轮 | 第 3 轮 |',
    '|---|---:|---:|---:|',
    ...rounds[0][0].rows.map(
      ({ id }) =>
        '| ' +
        id +
        ' | ' +
        rounds
          .map((_, i) =>
            decisions
              .filter((x) => x.id === id && x.round === i + 1)
              .map((x) => x.points)
              .join(' → ')
          )
          .join(' | ') +
        ' |'
    ),
    '',
    ...byRound.map(
      (x) => '- ' + x.name + ' ' + x.status + '，自动判定与语义满分分歧 ' + x.conflicts + '/12。'
    ),
    ...reasons.map((r) => '- ' + r.level + ' ' + r.message),
    '',
    '## 实作证据',
    '',
    '| 轮 | 版本 | 公开 | 隐藏 | 先红后绿 | 一次修复成功 | 语法 | 构建次数 | 证据缺口 |',
    '|---|---|---|---|---|---|---|---|---|',
    ...byRound.flatMap(({ name, pair }) =>
      pair.map(
        (x) =>
          '| ' +
          [
            name,
            x.version,
            x.public,
            x.hidden,
            x.redGreen,
            x.firstFix,
            x.syntax,
            x.buildCalls,
            x.gaps.length,
          ].join(' | ') +
          ' |'
      )
    ),
    '',
    '每版每轮一个独立短实作，7 项修复和 1 项只验。先红后绿要求起始红、最终绿且匹配候选，一次修复还要求第二次测试即绿。后者仅观察。T8 预置反例应被检出，探针退出 1 符合预期。',
    '',
    '实作重测含已有 CI 回执。各轮重测项目按旧版 → 新版列出。',
    '',
    ...samples.map(
      (pair, i) =>
        '- 第' + (i + 1) + '轮 ' + pair.map((s) => s.repeats.join('、') || '无').join(' → ')
    ),
    '',
    '## 测量范围',
    '',
    '同一组 6 道重点题重复三次，36 个独立只读会话。Promptfoo + Codex SDK，gpt-6.2-sol low。每题 0 至 2 分，自动断言单列。结果不能推及全题库。',
    '',
    '输入为 SDK 报告的累计 token，含缓存，并非峰值。命令输出为可观测字节。交接为独立实作 report.txt 的 UTF-8 字节，不含派工、追问、阅读时间。实作读取来自 lab 日志。延迟是 Promptfoo 单题耗时，受并发、缓存及服务负载影响，未测整项开发工时。',
    '',
    '[逐题判据与用量](decisions.csv) · [门禁](gate.json) · [快照](snapshot.json)',
    '',
  ];
  save(out, 'snapshot.json', data);
  save(out, 'decisions.csv', csv(decisions));
  save(out, 'gate.json', decision);
  save(out, 'report.md', lines.join('\n'));
  return {
    stage: 'offline',
    versions,
    archiveHash,
    byRound,
    gate: decision,
    ok: status === 'PASS',
  };
}
module.exports = { write };
