'use strict';
const path = require('node:path');
const assert = require('node:assert/strict');
const { parseArgs } = require('node:util');
const { save, json } = require('./files.cjs');
const { summarize } = require('./delivery.cjs');
const { discover, scan, recent } = require('./codex-session.cjs');

function role(agent) {
  if (/acceptance_a$|spec_acceptance$/.test(agent)) return '规格验收 A';
  if (/acceptance_b$|risk_acceptance$/.test(agent)) return '风险验收 B';
  if (/implement(ation)?$|_t\d+$/.test(agent)) return '实施';
  if (/integration$/.test(agent)) return '整合';
  return '子会话';
}

function matchChildren(data, all) {
  const { thread, spawns } = data;
  const children = all.filter((d) => d.thread.parent === thread.id);
  const unmatched = new Set(children);
  let missingChildren = 0;
  for (const call of spawns) {
    if (call.aborted) continue;
    const child = [...unmatched].find(
      (d) => call.child && (d.thread.id === call.child || d.thread.agent === call.child)
    );
    if (!child) {
      missingChildren++;
      continue;
    }
    unmatched.delete(child);
    child.blank = call.fork === 'none';
  }
  data.missingChildren = missingChildren;
}

function metrics(data, index) {
  const { thread, events, invalidRows, missingChildren } = data;
  const s = {
    session: 'S' + index,
    role: index === 0 ? '主控' : role(thread.agent),
    blankRequested: data.blank ?? null,
    invalidRows,
    missingChildren,
    input: 0,
    cached: 0,
    uncached: 0,
    output: 0,
    tokens: 0,
    responses: 0,
    tools: 0,
    questions: 0,
    followups: 0,
    continuations: 0,
    continuationTokens: 0,
    continuationUncached: 0,
    continuationOutput: 0,
    waits: 0,
    shortWaits: 0,
    timeouts: 0,
    shortTimeouts: 0,
    unknownWaits: 0,
    abortedWaits: 0,
    afterTimeoutInput: 0,
    afterTimeoutUncached: 0,
    repeatedCalls: 0,
    maxShortStreak: 0,
    samples: [],
  };
  const seen = new Map();
  let pendingTimeout = false,
    turns = 0,
    streak = 0;
  for (const e of events) {
    if (e.usage) {
      const { input, cached, output } = e.usage;
      s.responses++;
      s.input += input;
      s.cached += cached;
      s.uncached += input - cached;
      s.output += output;
      s.tokens += input + output;
      if (index && turns > 1) {
        s.continuationTokens += input + output;
        s.continuationUncached += input - cached;
        s.continuationOutput += output;
      }
      if (pendingTimeout) {
        s.afterTimeoutInput += input;
        s.afterTimeoutUncached += input - cached;
      }
      pendingTimeout = false;
    } else if (e.kind === 'call') {
      s.tools++;
      if (e.name === 'wait_agent') {
        s.waits++;
        s.unknownWaits++;
        if (e.timeout > 0 && e.timeout <= 60000) s.shortWaits++;
      } else streak = 0;
      if (e.name === 'followup_task') s.followups++;
      if (['request_user_input', 'request_user_input_async'].includes(e.name)) s.questions++;
      if (e.signature) {
        if (seen.has(e.signature)) {
          s.repeatedCalls++;
          if (s.samples.length < 3) s.samples.push([seen.get(e.signature), e.line]);
        } else seen.set(e.signature, e.line);
      }
    } else if (e.kind === 'wake') {
      if (typeof e.timedOut === 'boolean' || e.aborted) s.unknownWaits--;
      if (e.aborted) s.abortedWaits++;
      if (e.timedOut === true) {
        s.timeouts++;
        pendingTimeout = true;
        if (e.timeout > 0 && e.timeout <= 60000) {
          s.shortTimeouts++;
          s.maxShortStreak = Math.max(s.maxShortStreak, ++streak);
          continue;
        }
      }
      streak = 0;
    } else {
      if (e.kind === 'task_started' && ++turns > 1 && index) s.continuations++;
      pendingTimeout = false;
      streak = 0;
    }
  }
  if (!s.responses)
    for (const key of [
      'input',
      'cached',
      'uncached',
      'output',
      'tokens',
      'continuationTokens',
      'continuationUncached',
      'continuationOutput',
      'afterTimeoutInput',
      'afterTimeoutUncached',
    ])
      s[key] = null;
  s.complete = !data.incomplete && !missingChildren;
  return s;
}

function report(r) {
  const { total: t, usage: u, sessions, previous } = r;
  const supervisor = sessions[0];
  const repairs = sessions.filter((s) => s.role === '实施' && s.continuations);
  const lines = [
    '# Codex 离线行为评测',
    '',
    r.start + ' 至 ' + r.end + '，观测跨度 ' + (r.wallClockMs / 60000).toFixed(1) + ' 分钟。',
    u.complete
      ? '已匹配观测到的原生派工及用量。'
      : '有缺测，仅列可见用量。缺失子会话 ' + t.missingChildren + '，异常行 ' + t.invalidRows + '。',
    '',
    '主控等待请求 ' +
      supervisor.waits +
      ' 次，超时 ' +
      supervisor.timeouts +
      ' 次。超时后首轮输入 ' +
      (supervisor.afterTimeoutInput ?? '未知') +
      '，其中未缓存 ' +
      (supervisor.afterTimeoutUncached ?? '未知') +
      '。',
    '',
    '| 会话 | 角色推测 | 未缓存输入 | 缓存输入 | 输出 | 总 Token | 工具调用 | 等待 / 超时 | 续办 / Token | 重复调用 |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...[...sessions, t]
      .map((s) =>
        [
          s.session || '合计',
          s.role || '—',
          s.uncached,
          s.cached,
          s.output,
          s.tokens,
          s.tools,
          s.waits + ' / ' + s.timeouts,
          s.continuations + ' / ' + (s.continuationTokens ?? '未知'),
          s.repeatedCalls,
        ]
          .map((x) => x ?? '未知')
          .join(' | ')
      )
      .map((l) => '| ' + l + ' |'),
    '',
    '团队显式等待不超过 60 秒共 ' +
      t.shortWaits +
      ' 次，其中超时 ' +
      t.shortTimeouts +
      ' 次，最长连续短超时 ' +
      t.maxShortStreak +
      ' 次。等待请求中发出前取消 ' +
      t.abortedWaits +
      ' 次，结果未知 ' +
      t.unknownWaits +
      ' 次。',
    '超时后首轮可见输入 ' +
      (t.afterTimeoutInput ?? '未知') +
      '，其中未缓存 ' +
      (t.afterTimeoutUncached ?? '未知') +
      '。已包含在总量中，不代表可节省量。续派请求 ' +
      t.followups +
      ' 次，主动提问工具调用 ' +
      t.questions +
      ' 次。',
    '子会话续办的未缓存输入 ' +
      (t.continuationUncached ?? '未知') +
      '，输出 ' +
      (t.continuationOutput ?? '未知') +
      '。',
    '',
    '## 复核线索',
    '',
    ...repairs.map(
      (s) =>
        '- ' +
        s.session +
        ' 返工候选，实施续办 ' +
        s.continuations +
        ' 次，未缓存输入 ' +
        (s.continuationUncached ?? '未知') +
        '，输出 ' +
        (s.continuationOutput ?? '未知') +
        '。需对照验收退回记录确认。'
    ),
    ...sessions
      .filter((s) => s.samples.length)
      .map(
        (s) =>
          '- ' +
          s.session +
          ' 重复执行工具入参的日志行号 ' +
          s.samples.map((x) => x.join(' → ')).join('、')
      ),
    ...sessions
      .filter((s) => s.role.includes('验收'))
      .map(
        (s) =>
          '- ' +
          s.session +
          ' ' +
          s.role +
          '，' +
          (s.blankRequested ? '显式请求空白会话' : '未核实空白派工')
      ),
    '',
    '续办按子线程首轮后的任务统计，可能包含返工或补验。重复入参、短等待均需结合现场判断。角色来自路径，不能证明独立取证、质量或交付通过。',
  ];
  if (previous) {
    lines.push(
      '',
      '## 上次记录与本次记录',
      '',
      '仅并列描述，先核对范围、质量与缺测。上次用量' + (previous.complete ? '未见缺测。' : '有缺测。'),
      '',
      '| 指标 | 上次 | 本次 |',
      '|---|---:|---:|',
      ...[
        'tokens',
        'uncached',
        'output',
        'tools',
        'shortTimeouts',
        'repeatedCalls',
        'continuations',
        'wallClockMs',
      ].map(
        (k) =>
          '| ' +
          k +
          ' | ' +
          (previous[k] ?? '未知') +
          ' | ' +
          ((k === 'wallClockMs' ? r : t)[k] ?? '未知') +
          ' |'
      )
    );
  }
  return lines.join('\n') + '\n';
}

function run(args, out) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      recent: { type: 'boolean' },
      dir: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      previous: { type: 'string' },
    },
  });
  if (values.recent) {
    assert(
      out instanceof Map &&
        !positionals.length &&
        Object.keys(values).every((k) => ['recent', 'dir'].includes(k)),
      '请用 --stdout p3 behavior --recent [--dir <logs>] 只读列出候选'
    );
    return { candidates: recent(values.dir) };
  }
  assert(positionals.length === 1 && positionals[0], '需要一个主线程 ID');
  for (const v of [values.from, values.to])
    if (v !== undefined)
      assert(/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d\d:\d\d)$/i.test(v), '请用含时区的 ISO 时间');
  const from = values.from === undefined ? -Infinity : Date.parse(values.from);
  const to = values.to === undefined ? Infinity : Date.parse(values.to);
  assert(from <= to, '时间范围无效');
  const logs = discover(positionals[0], values.dir)
    .map((d) => scan(d, from, to))
    .filter((d, i) => i === 0 || d.events.length || d.invalidRows);
  assert(logs[0].events.length, '所选时段没有主线程活动');
  for (const log of logs) matchChildren(log, logs);
  const sessions = logs.map(metrics);
  const times = logs.flatMap((d) => d.events.map((e) => e.ms));
  const startMs = times.reduce((a, b) => Math.min(a, b)),
    endMs = times.reduce((a, b) => Math.max(a, b));
  // Reuse P3 accounting only. No acceptance or missed-defect verdict from telemetry.
  const { usage, wallClockMs } = summarize([
    {
      id: 'observed',
      startMs,
      endMs,
      accepted: false,
      rework: 0,
      known: 0,
      missed: 0,
      sessions: sessions.map((s) => s.session),
      usageComplete: sessions.every((s) => s.complete),
      usage: sessions.filter((s) => s.responses).map((s) => ({ ...s, id: s.session })),
    },
  ]);
  const total = {};
  for (const key of Object.keys(sessions[0])) {
    if (['input', 'cached', 'uncached', 'output', 'tokens'].includes(key)) continue;
    const numbers = sessions.map((s) => s[key]).filter(Number.isFinite);
    if (numbers.length)
      total[key] = key === 'maxShortStreak' ? Math.max(...numbers) : numbers.reduce((a, b) => a + b);
    else if (sessions[0][key] === null && key !== 'blankRequested') total[key] = null;
  }
  total.input = total.responses ? usage.input : null;
  total.cached = total.responses ? usage.cached : null;
  total.uncached = total.responses ? usage.input - usage.cached : null;
  total.output = total.responses ? usage.output : null;
  total.tokens = total.responses ? usage.input + usage.output : null;
  const result = {
    format: 'codex-behavior-v1',
    start: new Date(startMs).toISOString(),
    end: new Date(endMs).toISOString(),
    wallClockMs,
    usage,
    total,
    sessions,
  };
  if (values.previous) {
    const old = json(path.join(values.previous, 'result.json'));
    assert(old.format === result.format && old.ok === true, '需要同格式的历史行为评测目录');
    result.previous = { complete: old.usage.complete === true };
    for (const k of [...Object.keys(total), 'wallClockMs']) {
      const v = k === 'wallClockMs' ? old.wallClockMs : old.total[k];
      assert(v === null || Number.isSafeInteger(v), '历史指标无效');
      result.previous[k] = v;
    }
  }
  save(out, 'report.md', report(result));
  return result;
}
module.exports = { run };
