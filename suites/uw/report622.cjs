'use strict';
const { save, csv } = require('../../lib/files.cjs'),
  { gate } = require('../../lib/gate.cjs');
const delivery = require('../../lib/delivery.cjs'),
  { summarize } = require('../../lib/cases.cjs'),
  { usage } = require('../../lib/version-report.cjs');
const rules = require('./p3.cjs'),
  { versions } = require('./review622.cjs');
const sum = (rows, fn) => rows.reduce((s, x) => s + fn(x), 0);
const line = (a) => '| ' + a.join(' | ') + ' |';
const sec = (x) => (x / 1000).toFixed(1);
const percent = (x) => (x * 100).toFixed(1) + '%';
function write(out, data, { batch, field, costs, pilot }, complete, archiveHash) {
  const groups = [
    { name: '84题批答', rows: batch.rows.filter((x) => x.id <= 84) },
    { name: '迁移题', rows: batch.rows.filter((x) => x.id > 84) },
    ...[1, 2, 3].map((pass) => ({
      name: '现场第' + pass + '轮',
      rows: field.rows.filter((r) => r.pass === pass),
    })),
  ];
  const quality = groups.map((g) => ({ name: g.name, ...summarize(g.rows) }));
  const critical = [],
    missingRequired = [],
    unresolved = [],
    observations = [];
  for (const { id, level, why } of data.impact) {
    const list = level === 'critical' ? critical : level === 'review' ? unresolved : observations;
    list.push('批答第' + id + '题 ' + why);
  }
  const decisions = [];
  let conflicts = 0;
  for (const [i, g] of groups.entries()) {
    for (const r of g.rows) {
      const pair = (i < 2 ? data.batch : data.field).rounds[r.pass - 1];
      for (const [j, side] of pair.entries()) {
        const x = side.find((z) => z.id === r.id),
          score = j ? r.right : r.left;
        const verdict = rules.assess(r.id, x.answer);
        if (i >= 2 && j && verdict === 'fail')
          unresolved.push(g.name + ' ' + r.id + ' 反向判据命中，请核证');
        if (i >= 2 && x.auto !== (score === 2)) conflicts++;
        decisions.push({
          group: g.name,
          id: r.id,
          version: versions[j],
          position: r.first === j ? '甲' : '乙',
          score,
          p2: x.auto ?? '',
          p3: verdict,
          why: r.why,
          ms: x.ms ?? '',
          input: x.input ?? '',
          cached: x.cached ?? '',
          output: x.output ?? '',
        });
      }
      if (i < 2) continue;
      if (r.right === 0) unresolved.push(g.name + ' ' + r.id + ' 零分需核对影响');
      else if (r.right < r.left) observations.push(g.name + ' ' + r.id + ' 部分失分');
    }
  }
  const labs = data.labs.map((side, i) => {
    const ratios = (k) => [0, 1].map((j) => sum(side, (x) => +x.row[k].split('/')[j])).join('/');
    const attempts = side.map((l) => {
      const { id, row, gaps, startMs, endMs } = l;
      const accepted = complete(row, gaps);
      if (!accepted) missingRequired.push(id + ' 实作验证不完整');
      return {
        id,
        startMs,
        endMs,
        accepted,
        rework: 0,
        known: 1,
        missed: Number(row.probeStatus !== 1),
        sessions: [id],
        usage: [],
        usageComplete: false,
      };
    });
    const total = (k) => sum(side, (l) => l.row[k]);
    return {
      version: versions[i],
      public: ratios('public'),
      hidden: ratios('hidden'),
      redGreen: ratios('redGreen'),
      firstFix: ratios('firstFix'),
      syntax: ratios('build'),
      duplicate: total('duplicate'),
      handoff: total('handoff'),
      tests: total('tests'),
      gaps: side.flatMap((x) => x.gaps),
      ...delivery.summarize(attempts),
    };
  });
  const p2 = gate({ groups, labs, live: { pending: false, conflicts, errors: 0 } });
  if (labs[1].duplicate > labs[0].duplicate) observations.push('同条件重测增加，核对影响');
  if (!labs.every((x) => x.usage.complete))
    unresolved.push('真实短实作缺完整会话用量，无法判定开发总成本');
  if (costs[1].summary.deliveryRate < 1) critical.push('双会话样例未满足明确交付格式');
  if (costs.some((x) => !x.summary.usage.complete)) unresolved.push('双会话用量不全');
  if (quality[0].right.sum < quality[0].left.sum)
    observations.push('全库总分下降，单次批答无法判定稳定退化');
  const p3 = delivery.gate({ critical, missingRequired, unresolved, observations });
  const live = versions.map((version, i) => {
    const rows = data.field.rounds.flatMap((p) => p[i]);
    const u = usage({ rows });
    const rated = decisions.filter((d) => d.version === version && d.group.startsWith('现场'));
    return {
      version,
      ...u,
      score: sum(rated, (x) => x.score),
      total: u.input + u.output,
      review: rated.filter((x) => x.p3 === 'review').length,
      wrong: rated.filter((x) => x.p3 !== 'review' && (x.p3 === 'pass') !== (x.score === 2)).length,
    };
  });
  const pairTable = (name, rows, metrics) => [
    '',
    '## ' + name,
    '',
    line(['指标', ...versions, '新版变化']),
    '|---|---:|---:|---:|',
    ...metrics.map(([label, fn, format = (x) => x]) => {
      const [a, b] = rows.map(fn);
      return line([
        label,
        ...[a, b].map((x) => (x == null ? '缺测' : format(x))),
        Number.isFinite(a) && a !== 0 && Number.isFinite(b) ? percent(b / a - 1) : '—',
      ]);
    }),
  ];
  const costMetrics = [
    ['交付数 / 3', (x) => x.summary.accepted],
    ['平均端到端秒', (x) => x.summary.wallClockMs / 3, sec],
    ...['调度', '执行'].map((v, i) => [
      v + ' Token',
      (x) => sum(x.attempts, (a) => a.usage[i].input + a.usage[i].output),
    ]),
    ['总 Token', (x) => x.summary.usage.input + x.summary.usage.output],
    ['缓存输入', (x) => x.summary.usage.cached],
    ['每成功交付 Token', (x) => x.summary.tokensPerDelivery, Math.round],
  ];
  const md = [
    '# UW V6.2.1 → V6.2.2 对比',
    '',
    'P2 **' +
      p2.status +
      '** · P3 试算 **' +
      p3.status +
      '**，处置为 ' +
      p3.disposition +
      '。CLI 保留 P2 的发布判断，P3 不自动升级。',
    '',
    ...[...critical, ...missingRequired, ...unresolved].map((x) => '- ' + x),
    '- 另有 ' + observations.length + ' 项观察记录，详见门禁文件。',
    '',
    '## 语义盲评',
    '',
    '每题最高 2 分。全库与迁移题共 87 对，双评一致率 ' +
      percent(batch.agreement) +
      '，另裁 ' +
      batch.disputed.length +
      ' 对。现场 18 对一致率 ' +
      percent(field.agreement) +
      '，另裁 ' +
      field.disputed.length +
      ' 对。',
    '',
    '| 场景 | 对数 | 旧分 | 新分 | 旧满分 | 新满分 | 升 | 降 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...quality.map((x) =>
      line([
        x.name,
        x.n,
        x.left.sum,
        x.right.sum,
        x.left.counts[0],
        x.right.counts[0],
        x.gain,
        x.loss,
      ])
    ),
    ...pairTable('现场六题 × 三轮', live, [
      ['语义分 / 36', (x) => x.score],
      ['平均延迟秒', (x) => x.meanMs, sec],
      ['输入', (x) => x.input],
      ['未缓存输入', (x) => x.uncached],
      ['输出', (x) => x.output],
      ['输入加输出', (x) => x.total],
      ['P3 待复核 / 18', (x) => x.review],
      ['P3 自动与盲评不符', (x) => x.wrong],
    ]),
    '',
    '| 轮 | 版本 | 平均秒 | 输入 | 未缓存输入 | 输出 | 合计 |',
    '|---|---|---:|---:|---:|---:|---:|',
    ...data.field.rounds.flatMap((r, i) =>
      r.map((rows, j) => {
        const x = usage({ rows });
        return line([
          i + 1,
          versions[j],
          sec(x.meanMs),
          x.input,
          x.uncached,
          x.output,
          x.input + x.output,
        ]);
      })
    ),
    '',
    '模型 gpt-6.2-sol low。每题独立只读会话。缓存属于输入子集。延迟受并发、负载和缓存影响。批答每版共享一个独立上下文，不计入现场用量。',
    ...pairTable('短实作，每版三个独立执行者', labs, [
      ['通过自动验收 / 3', (x) => x.accepted],
      ['公开', (x) => x.public],
      ['隐藏', (x) => x.hidden],
      ['先红后绿', (x) => x.redGreen],
      ['一次修复', (x) => x.firstFix],
      ['执行阶段平均秒', (x) => x.wallClockMs / 3, sec],
      ['同条件重测', (x) => x.duplicate],
      ['交接字节', (x) => x.handoff],
      ['每交付 Token', (x) => x.tokensPerDelivery],
    ]),
    '',
    '执行时间按首个命令至交接完成计，不含排队与外部复核。T8 是只验不改的合成缺陷。六份探针复跑均退出 1，独立评审另已核对阻塞判断及复验职责。无实作用量，不能从交接字节推算成本。[复核记录与脱敏双会话事件](evidence.json)',
    ...pairTable('双会话验收样例，双方均知道格式', costs, costMetrics),
    '',
    '每次独立调度、执行各一轮，直接传入入口文档，结束于自动验证。所有有效尝试的输入加输出除以成功数。此项只测样例交付，不代表开发任务。无验收退回重试。',
    ...pairTable('诊断试跑，仅执行者收到输出格式', pilot, costMetrics),
    '',
    '首次试验 B2 仅交输入数组。因调度者未获输出格式，单列保留，不与同条件复测合并。更早的三次 Windows 本地执行服务启动失败未进入实作，作为环境错误排除。',
    '',
    '[逐题分数与用量](decisions.csv) · [门禁](gate.json) · [实作明细](labs.csv) · [冻结证据](snapshot.json)',
    '',
  ];
  save(out, 'decisions.csv', csv(decisions));
  save(
    out,
    'labs.csv',
    csv(
      data.labs.flat().map((l) => ({
        id: l.id,
        ms: l.endMs - l.startMs,
        ...l.row,
        repeats: l.duplicates.join(','),
      }))
    )
  );
  save(out, 'report.md', md.join('\n'));
  save(out, 'gate.json', { p2, p3 });
  save(out, 'snapshot.json', data);
  return {
    stage: 'offline',
    versions,
    archiveHash,
    gate: p2,
    p3,
    quality,
    live,
    labs,
    costs: costs.map((x) => x.summary),
    pilot: pilot.map((x) => x.summary),
    ok: p2.status === 'PASS',
  };
}
module.exports = { write };
