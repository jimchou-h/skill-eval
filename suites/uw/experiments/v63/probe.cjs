// Read-only role routing check. No real repository content is passed to the CLI.
const fs = require('node:fs'),
  p = require('node:path'),
  cp = require('node:child_process'),
  assert = require('node:assert/strict');
const { runtime, decode } = require('../../../../lib/codebuddy.cjs');
const { save } = require('../../../../lib/files.cjs');
assert.equal(process.argv[2], '--live');
const root = fs.mkdtempSync(p.resolve('runs/routing-'));
console.log(root);
for (const model of [null, 'minimax-m4']) {
  const folder = p.join(root, model || 'inherit'),
    cwd = p.join(folder, 'workspace');
  fs.mkdirSync(cwd, { recursive: true });
  const marker = require('node:crypto').randomBytes(6).toString('hex');
  save(cwd, 'value.txt', marker);
  const target = p.join(cwd, 'value.txt').replaceAll('\\', '/');
  save(folder, 'policy.json', {
    cwd,
    roles: ['auditor'],
    read: ['value.txt'],
    edit: [],
    model: 'inherit',
  });
  const command =
    'node "' +
    p.resolve('lib/team-hook.cjs').replaceAll('\\', '/') +
    '" "' +
    p.join(folder, 'policy.json').replaceAll('\\', '/') +
    '"';
  const settings = {
    hooks: { PreToolUse: [{ matcher: 'Read|Agent|Task', hooks: [{ type: 'command', command }] }] },
  };
  const role = {
    description: '只读核验',
    tools: ['Read'],
    prompt: '仅读取 ' + target + '，原样返回文件内容，不委派。',
    ...(model ? { model } : {}),
  };
  const prompt =
    '只使用一次 Agent 工具以前台方式派给 auditor 读取 ' +
    target +
    '，调用时省略 model，不得自行读取、重试或改用其他角色。仅返回子任务读到的内容。';
  const start = Date.now();
  const r = cp.spawnSync(
    process.execPath,
    [
      runtime(),
      '-p',
      prompt,
      '--model',
      'hy4flash',
      '--agents',
      JSON.stringify({ auditor: role }),
      '--settings',
      JSON.stringify(settings),
      '--setting-sources',
      'project',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--tools',
      'Agent,Read',
      '--allowedTools',
      'Agent(auditor)',
      'Read',
      '--output-format',
      'stream-json',
      '--verbose',
      '--max-turns',
      '6',
    ],
    { cwd, encoding: 'utf8', windowsHide: true, timeout: 200000, maxBuffer: 8388608 }
  );
  const result = { model, status: r.status, ms: Date.now() - start };
  try {
    const a = decode(r.stdout, 'hy4flash', result.ms);
    const call = a.events.find((e) => e.role === 'auditor' && e.ok);
    const childRead =
      !!call &&
      a.events.some(
        (e) => e.tool === 'Read' && e.ok && e.parent === call.id && e.file === 'value.txt'
      );
    const readByParent = a.events.some((e) => !e.parent && e.tool === 'Read' && e.ok);
    Object.assign(result, {
      main: a.models,
      child: a.childModels,
      childRead,
      readByParent,
      match: a.answer.includes(marker),
      leased: fs.existsSync(p.join(folder, 'auditor.lease')),
      input: a.input,
      output: a.output,
      verified:
        childRead &&
        !readByParent &&
        a.answer.includes(marker) &&
        a.models.length === 1 &&
        /^hy4-?flash$/.test(a.models[0]) &&
        a.childModels.length === 1 &&
        (model ? a.childModels[0] === model : /^hy4-?flash$/.test(a.childModels[0])),
    });
  } catch {
    result.verified = false;
  }
  save(folder, 'summary.json', result);
  console.log(result);
}
