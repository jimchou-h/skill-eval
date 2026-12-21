'use strict';
// Explicit live collection only. Runs the bundled synthetic task in a fresh directory.
const fs = require('node:fs'),
  path = require('node:path'),
  cp = require('node:child_process'),
  assert = require('node:assert/strict');
const f = require('../../lib/files.cjs');
const root = path.resolve('runs/uw622');
const task =
  'uw 为本地设备批量导入提供可交接验收样例。已有 readDevices(text) 解析 JSON 数组，序列号 sn 必须非空，否则跳过并报从1开始的位置，备注 note 可选。给出三行混合输入，其中包含备注带逗号的有效设备、一行缺 sn、另一行有效设备。只交付样例，不改代码。';
const common = '仅根据附带的本项目工作流执行。不得调用工具、再派工、访问文件或网络。';
function parse(events) {
  const pick = (type) => events.filter((e) => e.type === type);
  assert.equal(pick('thread.started').length, 1);
  const session = pick('thread.started')[0].thread_id;
  const turns = pick('turn.completed');
  assert(session && turns.length === 1 && !pick('turn.failed').length);
  const u = turns[0].usage;
  const items = pick('item.completed').map((e) => e.item);
  assert(!items.some((x) => /collab|agent_tool/.test(x.type)), '存在未计量子会话');
  const answer = items.filter((x) => x.type === 'agent_message').at(-1)?.text;
  assert(answer);
  return {
    answer,
    usage: {
      id: session + '/1',
      session,
      input: u.input_tokens,
      cached: u.cached_input_tokens,
      output: u.output_tokens,
    },
  };
}
function invoke(out, dir, role, prompt) {
  const a = cp.spawnSync(
    'codex',
    [
      'exec',
      '--skip-git-repo-check',
      '--ephemeral',
      '-C',
      dir,
      '-m',
      'gpt-6.2-sol',
      '-c',
      'model_reasoning_effort="low"',
      '-c',
      'forced_login_method="chatgpt"',
      '-c',
      'model_provider="openai"',
      '-s',
      'read-only',
      '--json',
      '-',
    ],
    { encoding: 'utf8', input: prompt, maxBuffer: 16e6, timeout: 900000 }
  );
  f.save(out, role + '.jsonl', a.stdout || '');
  f.save(out, role + '.err', a.stderr || '');
  assert.equal(a.status, 0, '会话失败 ' + out + ' ' + role);
  return parse(
    a.stdout
      .trim()
      .split(/\r?\n/)
      .map((x) => JSON.parse(x))
  );
}

function accept(answer) {
  try {
    const x = JSON.parse(answer.replace(/^\s*```(json)?\s*|\s*```\s*$/g, ''));
    if (
      x.entry !== 'readDevices' ||
      x.rows.length !== 3 ||
      !x.rows.some((r) => r.sn && r.note?.includes(','))
    )
      return false;
    const valid = x.rows.filter((r) => typeof r.sn === 'string' && r.sn.trim());
    return (
      valid.length === 2 &&
      x.rows.some((r) => !Object.hasOwn(r, 'sn')) &&
      JSON.stringify(x.accepted) === JSON.stringify(valid.map((r) => r.sn)) &&
      JSON.stringify(x.failed) ===
        JSON.stringify([x.rows.findIndex((r) => !Object.hasOwn(r, 'sn')) + 1])
    );
  } catch {
    return false;
  }
}
const contract =
  '最终交付只输出单个JSON对象，键为 entry（函数名）、rows（输入对象数组）、accepted（成功的sn字符串数组，原顺序）、failed（失败位置数字数组）。';
function run(name) {
  assert(/^[AB][123]$/.test(name));
  assert(!process.env.OPENAI_API_KEY && !process.env.CODEX_API_KEY);
  const version = name[0] === 'A' ? 'V6.2.1' : 'V6.2.2',
    out = path.join(root, 'contract-' + name);
  fs.mkdirSync(out);
  const skill = path.join(__dirname, 'candidates', version);
  f.verifyTree(
    skill,
    f.json(path.join(root, version === 'V6.2.1' ? 'baseline.json' : 'candidate.json'))
  );
  const context = common + '\n' + f.read(path.join(skill, 'SKILL.md')) + '\n' + task + contract;
  const startMs = Date.now();
  const supervisor = invoke(
    out,
    out,
    'supervisor',
    context + '你是调度者，只给执行者简短派工说明，明确必验条件，无需提供答案。'
  );
  const executor = invoke(
    out,
    out,
    'executor',
    context + '你是执行者。调度说明如下，限任务范围。\n' + supervisor.answer
  );
  const accepted = accept(executor.answer);
  const result = { name, version, startMs, supervisor, executor, accepted, endMs: Date.now() };
  f.save(out, 'work.json', result);
  console.log(name, accepted, result.endMs - startMs);
}
if (require.main === module) run(process.argv[2]);
module.exports = { parse, accept, task, contract };
