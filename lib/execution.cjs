'use strict';
const { save } = require('./files.cjs');
const sum = (rows, key) =>
  rows.every((r) => Number.isFinite(r[key])) ? rows.reduce((n, r) => n + r[key], 0) : null;

function summarize(rows) {
  const input = sum(rows, 'input'),
    output = sum(rows, 'output'),
    cached = sum(rows, 'cached');
  const passed = rows.filter((r) => r.auto === true).length;
  const failed = rows.filter((r) => r.auto === false).length;
  const ms = sum(rows, 'ms');
  return {
    total: rows.length,
    passed,
    failed,
    unchecked: rows.length - passed - failed,
    accuracy: passed + failed ? passed / (passed + failed) : null,
    ms,
    meanMs: ms === null || !rows.length ? null : ms / rows.length,
    commands: sum(rows, 'commandsCount'),
    repeatedCommands: sum(rows, 'repeatedCommands'),
    commandFailures: sum(rows, 'commandFailures'),
    childCalls: sum(rows, 'childCalls'),
    unknownExitCodes: sum(rows, 'unknownExitCodes'),
    casesWithToolErrors: sum(rows, 'hasToolError'),
    input,
    output,
    cached,
    tokens: input === null || output === null ? null : input + output,
  };
}

function execution(out, provider, metrics) {
  const rows = metrics.map((r) => {
    const commands = r.commandEvidence ?? [];
    const counts = commands.map((c) => c.command);
    return {
      id: r.id,
      provider,
      requestedModel:
        r.requestedModel ??
        (provider.startsWith('openai:codex-sdk:') ? provider.split(':').at(-1) : null),
      reportedModels: r.models ?? null,
      actualModel: r.actualModel ?? null,
      auto: r.auto,
      ms: r.ms,
      engineMs: r.engineMs ?? null,
      input: r.input,
      cached: r.cached,
      output: r.output,
      commandsCount: counts.length,
      repeatedCommands: counts.length - new Set(counts).size,
      commandFailures: commands.filter((c) => Number.isInteger(c.exitCode) && c.exitCode !== 0)
        .length,
      unknownExitCodes: commands.filter((c) => !Number.isInteger(c.exitCode)).length,
      hasToolError: r.events ? Number(r.events.some((e) => e.ok === false)) : null,
      changedFiles: r.changedFiles ?? null,
      childCalls: r.childCalls ?? null,
      fileChanges: r.fileChanges,
      skillCalls: r.skillCalls,
      commandEvidence: commands,
      events: r.events ?? null,
      source: r.source,
      evidenceFailures: r.evidenceFailures ?? [],
      verification: r.verification ?? null,
      cacheSource: r.cacheSource ?? null,
      childModels: r.childModels ?? null,
    };
  });
  const summary = summarize(rows);
  save(out, 'execution.json', { schema: 1, provider, summary, rows });
  const show = (n) => n ?? '未测';
  save(
    out,
    'execution.md',
    [
      '# 执行报告',
      '',
      '采集来源 `' +
        provider +
        '`。自动判定通过 ' +
        summary.passed +
        '，失败 ' +
        summary.failed +
        '，未测 ' +
        summary.unchecked +
        '。',
      '',
      '| 题号 | 自动判定 | 耗时 ms | 输入 | 缓存读取 | 输出 | 命令次数 | 重复命令 | 外部测试 |',
      '|---|---|---:|---:|---:|---:|---:|---:|---|',
      ...rows.map(
        (r) =>
          '| ' +
          [
            String(r.id)
              .replaceAll('|', '/')
              .replace(/[\r\n]/g, ' '),
            r.auto === null ? '未测' : r.auto ? '通过' : '失败',
            r.ms,
            r.input,
            r.cached,
            r.output,
            r.commandsCount,
            r.repeatedCommands,
            r.verification ? (r.verification.passed ? '通过' : '失败') : '未测',
          ]
            .map(show)
            .join(' | ') +
          ' |'
      ),
      '',
      '总 Token ' +
        show(summary.tokens) +
        '，缓存已包含于输入。同一题内完全相同的命令按重复计，可能包含必要复验。缺少用量时不估算。',
      '',
      '详见 [执行证据](execution.json) 与 [逐题判据](metrics.json)。',
      '',
    ].join('\n')
  );
  return summary;
}
module.exports = { summarize, execution };
