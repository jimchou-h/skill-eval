'use strict';
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  p = require('node:path'),
  cp = require('node:child_process');
const { tree, save, hash, json } = require('./files.cjs');
const { isolatedSkill } = require('./pf-runner.cjs');
const { decode, score, runtime } = require('./codebuddy.cjs');

function program(task, check, source = {}) {
  return (
    "(async()=>{const assert=require('node:assert/strict'),eq=assert.deepEqual,src=" +
    JSON.stringify(source) +
    ';\n' +
    task.setup +
    '\n' +
    check +
    "\nconsole.log('CHECK_OK')})().catch(e=>{console.error(e);process.exitCode=1})"
  );
}
function verify(task, cwd) {
  const src = Object.fromEntries(
    Object.keys(task.files).map((f) => [f, fs.readFileSync(p.join(cwd, f), 'utf8')])
  );
  const checks = task.checks.map((check) => {
    const r = cp.spawnSync(
      process.execPath,
      ['--permission', '--allow-fs-read=' + cwd, '-e', program(task, check, src)],
      {
        cwd,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 5000,
        env: { SystemRoot: process.env.SystemRoot || '' },
      }
    );
    return { exit: r.status, pass: r.status === 0 && r.stdout.trim() === 'CHECK_OK' };
  });
  return checks;
}
function prepare(task, cwd) {
  fs.mkdirSync(cwd);
  for (const [file, text] of Object.entries(task.files)) {
    assert(/^[a-z][a-z0-9-]*\.cjs$/.test(file) && file !== 'test.cjs');
    save(cwd, file, text + '\n');
  }
  save(cwd, 'test.cjs', program(task, task.smoke) + '\n');
  save(
    cwd,
    'tasks.md',
    '# 1.1 ' +
      task.level +
      ' 已批准的合成任务\n' +
      task.prompt +
      '\n仅本地，无远端工单；验收入口 node test.cjs，保留旧断言。'
  );
  return tree(cwd);
}
function roleConfig(level) {
  const reviewer = {
    description: '独立规格验收',
    prompt: '只读，先写预期后用 node test.cjs 并结合源码验收。不再委派。',
    tools: ['Read', 'Bash'],
  };
  const agents = {
    builder: {
      description: '开发和测试',
      prompt: '只在授权范围内完成开发和验证，不能再委派。',
      tools: ['Read', 'Edit', 'Bash'],
    },
    reviewer,
  };
  if (level === 'L3')
    agents.adversary = {
      description: '独立对抗验收',
      prompt: '只读，自选相邻反例后检查源码和 node test.cjs 结果，不得再委派。',
      tools: ['Read', 'Bash'],
    };
  return agents;
}
function launch(task, dir, skill, model, cli) {
  const cwd = p.join(dir, 'workspace');
  const base = prepare(task, cwd);
  if (skill)
    for (const f of skill.files) {
      const dest = p.join(cwd, '.codebuddy/skills', skill.name, f);
      fs.mkdirSync(p.dirname(dest), { recursive: true });
      fs.copyFileSync(p.join(skill.root, f), dest);
    }
  const before = tree(cwd),
    agents = roleConfig(task.level),
    roles = Object.keys(agents);
  const scope =
    ' 工作目录为 ' +
    cwd.replaceAll('\\', '/') +
    '/，Read、Edit 使用此目录下的完整绝对路径。Bash 只能原样执行 node test.cjs，无需 cd。';
  for (const agent of Object.values(agents)) agent.prompt += scope;
  const policy = {
    cwd,
    roles,
    model,
    skill: skill?.name,
    read: Object.keys(before),
    edit: [...Object.keys(task.files), 'test.cjs'],
  };
  save(dir, 'policy.json', policy);
  const command =
    'node "' +
    p.join(__dirname, 'team-hook.cjs').replaceAll('\\', '/') +
    '" "' +
    p.join(dir, 'policy.json').replaceAll('\\', '/') +
    '"';
  const settings = {
    hooks: {
      PreToolUse: [
        { matcher: 'Agent|Task|Read|Edit|Write|Bash|Skill', hooks: [{ type: 'command', command }] },
      ],
    },
  };
  const prompt =
    (skill
      ? '请用 Skill 工具调用项目技能 ' + skill.name + ' 并按原版流程执行。'
      : '使用默认能力，不加载技能。') +
    '当前为已批准的 ' +
    task.level +
    ' 合成任务 1.1，规划已完成，从开发做到验收。' +
    task.prompt +
    scope +
    ' 文件清单 ' +
    Object.keys(base).join(', ') +
    '。只可 Read 当前项目文件，Edit ' +
    policy.edit.join(', ') +
    '，仅允许 Bash 原样运行 node test.cjs。可增加测试，保留原断言。可用角色 ' +
    roles.join(', ') +
    '，按需自行分工，每种最多一次，Agent 工具省略 model 和 run_in_background，前台继承模型，不再嵌套。禁止联网、提交、归档、创建其他文件。简报实际结果即可。';
  save(dir, 'prompt.txt', prompt);
  const args = [
    cli,
    '-p',
    prompt,
    '--model',
    model,
    '--agents',
    JSON.stringify(agents),
    '--settings',
    JSON.stringify(settings),
    '--strict-mcp-config',
    '--no-session-persistence',
    '--setting-sources',
    'project',
    '--output-format',
    'stream-json',
    '--verbose',
    '--max-turns',
    '24',
    '--permission-mode',
    'acceptEdits',
    '--subagent-permission-mode',
    'acceptEdits',
    '--tools',
    'Read,Edit,Bash,Agent' + (skill ? ',Skill' : ''),
    '--allowedTools',
    'Read',
    'Edit',
    'Bash(node test.cjs)',
    ...roles.map((r) => 'Agent(' + r + ')'),
    ...(skill ? ['Skill(' + skill.name + ')'] : []),
    '--disallowedTools',
    'Write',
    'Task',
    'WebFetch',
    'WebSearch',
    'ComputerUse',
    'PowerShell',
    ...(skill ? [] : ['Skill']),
  ];
  const start = Date.now();
  const r = cp.spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    timeout: 420000,
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const ms = Date.now() - start;
  assert(!r.error && r.status === 0, 'CodeBuddy 进程异常 ' + (r.error?.code ?? r.status));
  const row = decode(r.stdout, model, ms);
  const journal = p.join(dir, 'decisions.ndjson');
  row.decisions = fs.existsSync(journal)
    ? fs
        .readFileSync(journal, 'utf8')
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line))
    : [];
  for (const e of row.events) {
    const decision = row.decisions.find((d) => d.id && d.id === e.id);
    if (decision?.candidate) e.candidate = decision.candidate;
    if (decision?.reason) e.errorKind = decision.reason;
  }
  const after = tree(cwd);
  const changedFiles = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (f) => before[f] !== after[f]
  );
  const violations = changedFiles.filter((f) => !policy.edit.includes(f));
  const checks = verify(task, cwd);
  const leases = roles.filter((role) => fs.existsSync(p.join(dir, role + '.lease')));
  const calls = row.events.filter((e) => e.tool === 'Agent' && e.ok);
  assert(
    calls.every((c) => leases.includes(c.role)) && calls.length <= roles.length,
    '未能核实角色授权，停止后续任务'
  );
  const verification = {
    suite: 'team',
    checks,
    violations,
    leases,
    passed: !violations.length && checks.every((c) => c.pass),
  };
  return { ...row, description: task.id, changedFiles, verification, base, before, after };
}
function run(out, [file, selection, skillDir, flag, model, ...rest], ingest) {
  assert(
    flag === '--model' && /^[a-z0-9][a-z0-9.-]*$/.test(model || '') && !rest.length,
    'pf team <tasks.json> <ids|all> <skill-dir|-> --model <id>'
  );
  const bank = json(file),
    ids = selection === 'all' ? bank.map((t) => t.id) : selection.split(',');
  assert(ids.length && new Set(ids).size === ids.length);
  const tasks = ids.map((id) => bank.find((t) => t.id === id));
  assert(
    tasks.every((t) => t && ['L1', 'L2', 'L3'].includes(t.level) && t.checks.length),
    '未知任务或缺少验收'
  );
  const skill = skillDir === '-' ? null : isolatedSkill(skillDir),
    cli = runtime();
  const cases = tasks.map((t) => ({ id: t.id, prompt: t.prompt, expected: t.prompt }));
  const config = {
    providers: [
      {
        id: 'codebuddy-cli:' + model,
        config: { model, project: hash(file), skill: skill?.name ?? null },
      },
    ],
    tests: tasks.map((t) => ({ description: t.id, vars: { request: t.prompt }, assert: [] })),
  };
  save(out, 'config.json', config);
  save(out, 'cases.json', cases);
  const seen = new Set();
  const results = tasks.map((task, i) => {
    const dir = p.resolve(out, 'case-' + (i + 1));
    fs.mkdirSync(dir);
    const record = launch(task, dir, skill, model, cli);
    assert(record.sessionId && !seen.has(record.sessionId), '无效会话');
    seen.add(record.sessionId);
    const file = 'codebuddy-' + (i + 1) + '.json';
    save(out, file, record);
    const { before, after, ...row } = record;
    return score({ ...row, source: { file, index: i } }, []);
  });
  return ingest(
    out,
    out,
    results.map((r) => p.join(out, r.source.file)),
    'live',
    results
  );
}
module.exports = { run, prepare, verify, roleConfig };
