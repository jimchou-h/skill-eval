'use strict';
const { save, csv } = require('./files.cjs');
const { gate } = require('./gate.cjs');
const { summarize } = require('./cases.cjs');
const assert = require('node:assert/strict');
const cell = (x) =>
  String(x ?? '—')
    .replaceAll('|', '\\|')
    .replace(/[<>\r\n]/g, ' ');
const line = (cols) => '| ' + cols.map(cell).join(' | ') + ' |';
const label = (b) => (b ? '通过' : '未通过');
function usage({ rows }) {
  const sum = (k) =>
    rows.every((r) => Number.isFinite(r[k])) ? rows.reduce((s, r) => s + r[k], 0) : null;
  const ms = sum('ms');
  return {
    sessions: rows.length,
    passed: rows.filter((r) => r.auto).length,
    input: sum('input'),
    uncached: sum('input') === null || sum('cached') === null ? null : sum('input') - sum('cached'),
    commandBytes: sum('commandBytes'),
    cached: sum('cached'),
    output: sum('output'),
    meanMs: ms === null ? null : Math.round(ms / rows.length),
  };
}
function write(out, data, review) {
  const { versions, groups, labs, scans, runs } = data;
  const liveRows = [],
    summary = groups.map(({ name, rows }) => ({ name, ...summarize(rows) }));
  let live;
  if (runs) {
    live = { pending: !review, conflicts: 0, errors: 0, usage: runs.map(usage) };
    for (const [i, r] of runs[0].rows.entries()) {
      const other = runs[1].rows[i],
        score = review ? groups.at(-1).rows[i] : null;
      assert(r.id === other.id && (!review || score?.id === r.id));
      const clash = (x, n) => (score ? x.auto !== (n === 2) : null);
      const leftConflict = clash(r, score?.left),
        rightConflict = clash(other, score?.right);
      live.conflicts += Number(leftConflict) + Number(rightConflict);
      const missed = (x) =>
        x.assertions
          .filter((a) => !a.pass)
          .map((a) => a.assertion.type + ' ' + a.assertion.value)
          .join(' / ');
      liveRows.push({
        id: r.id,
        oldAuto: r.auto,
        newAuto: other.auto,
        oldInput: r.input,
        newInput: other.input,
        oldCached: r.cached,
        newCached: other.cached,
        oldCommandBytes: r.commandBytes,
        newCommandBytes: other.commandBytes,
        oldScore: score?.left ?? '',
        newScore: score?.right ?? '',
        leftConflict,
        rightConflict,
        oldMiss: missed(r),
        newMiss: missed(other),
        oldIs: score ? (score.first ? '乙' : '甲') : '',
        why: score?.why ?? '',
      });
    }
    save(out, 'live.csv', csv(liveRows));
  }
  const decision = gate({ groups, labs, live });
  const rows = groups.flatMap((g) =>
    g.rows.map((r) => ({
      group: g.name,
      id: r.id,
      pass: r.pass,
      oldIs: r.first ? '乙' : '甲',
      old: r.left,
      new: r.right,
      delta: r.right - r.left,
      why: r.why,
    }))
  );
  save(out, 'decisions.csv', csv(rows));
  save(out, 'gate.json', decision);
  const md = [
    '# UW · ' + versions.join(' → '),
    '',
    '**' +
      decision.status +
      ' · ' +
      { PASS: '通过', REVIEW: '需复核', BLOCK: '阻断' }[decision.status] +
      '**',
    runs
      ? review
        ? '历史全量回放与现场匿名评审分列。'
        : '等待现场盲评。仅向评审提供 [blind.json](blind.json)。'
      : '离线全量回放，未发起模型请求。',
    ...decision.reasons.map((x) => '- ' + x.level + ' · ' + x.message),
    '',
    '## 决策质量',
    ...(data.archiveHash
      ? [
          '',
          '全库批答每版各用一个独立会话，题间共享上下文。两位评审的成对一致率 ' +
            (data.agreement * 100).toFixed(1) +
            '%，裁决 ' +
            data.disputed.length +
            ' 题。现场样本单列。',
        ]
      : []),
    '',
    line(['分组', '样本', '旧版满分', '新版满分', '旧版总分', '新版总分', '升', '降']),
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...summary.map((s) =>
      line([s.name, s.n, s.left.counts[0], s.right.counts[0], s.left.sum, s.right.sum, s.gain, s.loss])
    ),
    '',
    '历史覆盖 ' +
      new Set(rows.filter((r) => r.group !== '现场盲评').map((r) => r.id)).size +
      ' 个题号。复测单列，每题最高 2 分。甲乙顺序逐题随机，表内标注旧版对应位置。',
    '',
    '### 退步题',
    '',
    line(['分组', '题号', '轮次', '旧版位置', '分数变化', '评审理由']),
    '|---|---:|---:|---|---|---|',
    ...rows
      .filter((r) => r.delta < 0)
      .map((r) => line([r.group, r.id, r.pass, r.oldIs, r.old + ' → ' + r.new, r.why])),
    '',
    '[全部逐题对照](decisions.csv) · [门禁明细](gate.json)',
    '',
    '## 历史实作与版本规模',
    '',
    line([
      '版本',
      '公开',
      '隐藏',
      '先红后绿',
      '一次修复成功',
      '语法',
      '读取',
      '测试',
      '同条件重测',
      '交接字节',
      '证据缺口',
      '入口字节',
      '文档字节',
    ]),
    '|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|',
    ...labs.map((l, i) =>
      line([
        versions[i],
        l.public,
        l.hidden,
        l.redGreen,
        l.firstFix,
        l.syntax,
        l.reads,
        l.tests,
        l.duplicate,
        l.handoff,
        l.gaps.length,
        scans[i].entryBytes,
        scans[i].markdownBytes,
      ])
    ),
    '',
    data.archiveHash
      ? '每侧实作一长两短。此处回放已核验的记录。重测按测试、实现、断言与退出码匹配，包含 CI。先红后绿允许中途失败。一次修复成功要求首红后紧接通过。'
      : '实作在本地副本复跑，读取、重测与交接来自历史轨迹。文档字节不能换算为实际上下文用量。',
  ];
  if (versions.includes('V6') && data.digestMismatches?.length)
    md.push('V6 历史交接摘要差异 ' + data.digestMismatches.join('、') + '，保留原件并按构建记录核对。');
  if (scans.some((x) => x.externalUnchecked?.length))
    md.push('未提供同级技能目录，外部文档链接未核验。');
  if (live) {
    md.push(
      '',
      '## 现场采集 · P1.1',
      ...(review?.judges === 2
        ? [
            '',
            '独立双评的成对分数一致率 ' +
              (review.agreement * 100).toFixed(1) +
              '%，第三人裁决 ' +
              review.disputed.length +
              ' 题。',
          ]
        : []),
      '',
      line([
        '版本',
        '会话',
        '自动通过',
        '输入 token',
        '缓存输入',
        '未缓存输入',
        '命令输出字节',
        '输出 token',
        '平均毫秒',
      ]),
      '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
      ...live.usage.map((u, i) =>
        line([
          versions[i],
          u.sessions,
          u.passed,
          u.input,
          u.cached,
          u.uncached,
          u.commandBytes,
          u.output,
          u.meanMs,
        ])
      ),
      '',
      live.pending
        ? '未评，不计分歧。'
        : '两版共 ' + live.conflicts + ' 份答卷的自动判断与语义满分判定不同。',
      data.archiveHash
        ? '现场为独立会话，token 为累计输入量，包含缓存命中，不代表峰值。'
        : '第 68 题明确 CSV 导出和实际文件要求，与历史题面分开解读。',
      '',
      line(['题号', '旧自动', '新自动', '旧分', '新分', '分歧版本']),
      '|---:|---|---|---:|---:|---|',
      ...liveRows.map((r) =>
        line([
          r.id,
          label(r.oldAuto),
          label(r.newAuto),
          r.oldScore,
          r.newScore,
          [r.leftConflict && versions[0], r.rightConflict && versions[1]].filter(Boolean).join('、') ||
            '—',
        ])
      ),
      '',
      '[自动断言、语义理由与映射](live.csv)'
    );
  }
  md.push(
    '',
    '## 门禁口径',
    '',
    '按组独立判定。总分或满分题数下降、新增零分、实作检查或证据不完整时阻断。其余单题下降、同条件重测增加、待评或自动与语义分歧需复核。通过也不会自动发布。',
    '',
    '[核对快照](snapshot.json) · [机器可读结果](result.json)' +
      (review ? '' : ' · [历史证据](history/report.md)'),
    ''
  );
  save(out, 'report.md', md.join('\n'));
  return { gate: decision, summary, live, report: 'report.md' };
}
module.exports = { write, usage };
