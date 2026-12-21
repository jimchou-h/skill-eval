'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const { save, hash, tree, json } = require('./files.cjs');
const { inlineTests, isolatedSkill } = require('./pf-runner.cjs');
const number = (x) => (Number.isSafeInteger(x) && x >= 0 ? x : null);

function attribution(steps, calls, input, output) {
  const fresh = () => ({ input: 0, output: 0, tokens: 0, turns: 0 });
  const main = fresh(),
    roles = Object.create(null);
  let ins = 0,
    outs = 0;
  for (const step of steps) {
    const parent = calls.get(step.parent);
    if (step.parent && !parent?.role) return null;
    const target = step.parent ? (roles[parent.role] ??= fresh()) : main;
    ins += step.input;
    outs += step.output;
    target.input += step.input;
    target.output += step.output;
    target.tokens += step.input + step.output;
    target.turns++;
  }
  return steps.length && ins === input && outs === output ? { main, roles } : null;
}

function decode(text, requestedModel, ms) {
  const rows = text
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        throw Error('CodeBuddy 流中存在无效 JSON');
      }
    });
  const results = rows.filter((x) => x.type === 'result');
  const end = results[0];
  assert(
    results.length === 1 &&
      end.is_error === false &&
      typeof end.result === 'string' &&
      end.result.trim(),
    'CodeBuddy 未正常完成，请确认登录、额度及最终结果'
  );
  const events = [],
    calls = new Map(),
    models = new Set(),
    children = new Set();
  const steps = [];
  for (const row of rows) {
    const parent = row.parent_tool_use_id ?? null;
    const u = row.type === 'assistant' && row.message?.usage;
    if (
      u &&
      number(u.input_tokens) !== null &&
      number(u.output_tokens) !== null &&
      (u.input_tokens || u.output_tokens)
    ) {
      steps.push({
        parent,
        input: u.input_tokens,
        output: u.output_tokens,
        cached: number(u.cache_read_input_tokens),
      });
    }
    if (row.type === 'assistant' && row.message?.model)
      (parent ? children : models).add(row.message.model);
    for (const item of Array.isArray(row.message?.content) ? row.message.content : []) {
      if (item.type === 'tool_use') {
        assert(item.id && !calls.has(item.id), '重复或缺失的工具调用 ID');
        const i = item.input ?? {};
        const event = { id: item.id, parent, tool: item.name, ok: null };
        if (item.name === 'Skill') event.skill = i.skill;
        if (item.name === 'Agent' || item.name === 'Task') {
          event.role = i.subagent_type;
          event.sentChars = typeof i.prompt === 'string' ? i.prompt.length : null;
        }
        if (item.name === 'Bash' || item.name === 'PowerShell') event.command = i.command;
        if (i.file_path) event.file = path.basename(i.file_path);
        events.push(event);
        calls.set(item.id, event);
      }
      if (item.type === 'tool_result') {
        const event = calls.get(item.tool_use_id);
        assert(event && event.ok === null, '无法匹配 CodeBuddy 工具结果');
        const content =
          typeof item.content === 'string'
            ? item.content
            : Array.isArray(item.content)
            ? item.content.map((c) => c.text).join('\n')
            : '';
        event.ok = item.is_error !== true;
        event.replyChars = content.length;
        if (!event.ok)
          event.errorKind =
            content.match(/\[team:([a-z-]+)\]/)?.[1] ??
            (/permission|denied/i.test(content)
              ? 'permission'
              : /does not exist|not found/i.test(content)
              ? 'missing'
              : 'other');
        if (event.command) {
          const match = content.match(/(?:^|\n)Exit Code:\s*(-?\d+)\s*(?:\nSignal:[^\n]*)?\s*$/);
          event.exitCode = match ? Number(match[1]) : null;
        }
      }
    }
  }
  const usage = end.usage ?? {},
    byModel = Object.values(end.modelUsage ?? {});
  const input = number(usage.input_tokens),
    output = number(usage.output_tokens);
  const childCalls = events.filter((e) => ['Agent', 'Task'].includes(e.tool)).length;
  let cached = number(usage.cache_read_input_tokens),
    cacheSource = 'usage';
  // The top-level cache may omit children. Only prefer the breakdown when it reconciles.
  if (
    byModel.length &&
    byModel.every(
      (x) =>
        number(x.inputTokens) !== null &&
        number(x.cacheReadInputTokens) !== null &&
        number(x.cacheCreationInputTokens ?? 0) !== null
    ) &&
    byModel.reduce(
      (s, x) => s + x.inputTokens + x.cacheReadInputTokens + (x.cacheCreationInputTokens ?? 0),
      0
    ) === input
  ) {
    cached = byModel.reduce((s, x) => s + x.cacheReadInputTokens, 0);
    cacheSource = 'modelUsage';
  } else if (childCalls || input === null || cached > input) cached = null;
  const skillCalls = events.filter((e) => e.ok && e.skill).map((e) => e.skill);
  const commandEvidence = events
    .filter((e) => e.command)
    .map((e) => ({
      command: e.command,
      exitCode: e.exitCode ?? null,
      skillContent: false,
    }));
  const evidenceFailures = events
    .filter((e) => !e.ok || (e.command && e.exitCode !== 0))
    .map((e) => e.id);
  return {
    answer: end.result,
    steps,
    breakdown: attribution(steps, calls, input, output),
    requestedModel,
    actualModel: models.size === 1 ? [...models][0] : null,
    models: [...models],
    childModels: [...children],
    ms,
    engineMs: number(end.duration_ms),
    input,
    output,
    cached,
    cacheSource: cached === null ? null : cacheSource,
    reportedCache: number(usage.cache_read_input_tokens),
    childCalls,
    events,
    commandEvidence,
    commands: commandEvidence.map((c) => c.command),
    evidenceFailures,
    skillCalls,
    fileChanges: events.filter((e) => e.ok && ['Edit', 'Write'].includes(e.tool)).length,
    sessionId: end.session_id ?? null,
    traceId: null,
    spans: null,
    estimatedCost: null,
  };
}

function score(row, assertions) {
  const checks = assertions.map((assertion) => {
    const { type, value } = assertion,
      answer = row.answer;
    let pass;
    switch (type) {
      case 'equals':
        pass = answer === value;
        break;
      case 'contains':
        pass = answer.includes(value);
        break;
      case 'not-contains':
        pass = !answer.includes(value);
        break;
      case 'regex':
        pass = new RegExp(value).test(answer);
        break;
      case 'skill-used':
        pass = row.skillCalls.includes(value);
        break;
      case 'not-skill-used':
        pass = !row.skillCalls.includes(value);
        break;
      default:
        throw Error('未知判据 ' + type);
    }
    return { assertion, pass };
  });
  // A verified final candidate can recover from failed intermediate attempts.
  // The process evidence remains visible even after successful verification.
  const blocked = row.verification ? !row.verification.passed : row.evidenceFailures.length > 0;
  return {
    ...row,
    assertions: checks,
    auto: blocked
      ? false
      : checks.length
      ? checks.every((x) => x.pass)
      : row.verification?.suite === 'team'
      ? row.verification.passed
      : null,
  };
}

function runtime() {
  for (const key of [
    'CODEBUDDY_API_KEY',
    'CODEBUDDY_AUTH_TOKEN',
    'ANTHROPIC_API_KEY',
    'OPENAI_API_KEY',
    'CODEX_API_KEY',
  ])
    assert(!process.env[key], '请先移除环境变量 ' + key + '，仅支持已有登录');
  const root =
    process.env.SKILL_EVAL_CODEBUDDY_HOME || path.resolve(__dirname, '../integrations/codebuddy');
  const dir = path.resolve(root, 'node_modules/@tencent-ai/codebuddy-code');
  assert(
    fs.existsSync(path.join(dir, 'package.json')),
    '请安装 CodeBuddy Code 2.185.0 或设置 SKILL_EVAL_CODEBUDDY_HOME'
  );
  const pkg = json(path.join(dir, 'package.json'));
  assert(
    pkg.name === '@tencent-ai/codebuddy-code' && pkg.version === '2.185.0',
    '需要 CodeBuddy Code 2.185.0'
  );
  return path.join(dir, 'bin/codebuddy');
}

function run({ out, config, skillDir, fixture }) {
  const { model } = config.providers[0].config;
  const tests = inlineTests(config.tests);
  const skill = isolatedSkill(skillDir),
    cli = runtime(),
    seen = new Set();
  const project = fixture && require('./codebuddy-project.cjs').load(fixture);
  return tests.map((test, i) => {
    const cwd = path.resolve(out, 'case-' + (i + 1));
    fs.mkdirSync(cwd);
    for (const f of skill.files) {
      const dest = path.join(cwd, '.codebuddy', 'skills', skill.name, f);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(skill.root, f), dest, fs.constants.COPYFILE_EXCL);
    }
    if (project) project.copy(cwd);
    const before = tree(cwd);
    const args = [
      cli,
      '-p',
      test.vars.request,
      '--model',
      model,
      '--strict-mcp-config',
      '--no-session-persistence',
      '--setting-sources',
      'project',
      '--output-format',
      'stream-json',
      '--verbose',
      '--max-turns',
      '18',
      '--tools',
      project ? 'Skill,Read,Edit,Bash' : 'Skill,Read',
      '--permission-mode',
      project ? 'acceptEdits' : 'default',
      ...(project ? project.args(cwd) : []),
      '--allowedTools',
      'Read',
      'Skill(' + skill.name + ')',
      ...(project ? ['Edit', 'Bash(node test.cjs)'] : []),
      '--disallowedTools',
      'Agent',
      'Task',
      'WebFetch',
      'WebSearch',
      'PowerShell',
      'ComputerUse',
      'Write',
      ...(!project ? ['Edit', 'Bash'] : []),
    ];
    const start = Date.now();
    const r = cp.spawnSync(process.execPath, args, {
      cwd,
      encoding: 'utf8',
      timeout: 240000,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const ms = Date.now() - start;
    assert(!r.error && r.status === 0, 'CodeBuddy 进程失败 ' + (r.error?.code ?? r.status));
    const row = decode(r.stdout, model, ms);
    assert(row.sessionId && !seen.has(row.sessionId), '缺失或重复的会话 ID');
    seen.add(row.sessionId);
    const after = tree(cwd);
    row.changedFiles = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
      (f) => before[f] !== after[f]
    );
    if (project) {
      row.verification = project.verify(cwd, row.changedFiles);
      row.ms = Date.now() - start;
    } else if (row.changedFiles.length) row.evidenceFailures.push('unexpected-write');
    const file = 'codebuddy-' + (i + 1) + '.json';
    save(out, file, { ...row, description: test.description, before, after });
    return score(
      { ...row, description: test.description, source: { file, index: i } },
      test.assert
    );
  });
}
module.exports = { run, decode, score, runtime };
