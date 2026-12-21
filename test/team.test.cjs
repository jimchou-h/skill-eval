'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  p = require('node:path'),
  os = require('node:os');
const { authorize } = require('../lib/team-hook.cjs');
const { prepare, verify, roleConfig } = require('../lib/team.cjs');
const tasks = require('../examples/team/tasks.json');
const { dispatch } = require('../lib/pf.cjs');
const { save, json } = require('../lib/files.cjs');
function tmp(t) {
  const root = fs.mkdtempSync(p.join(os.tmpdir(), 'team-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true, maxRetries: 4 }));
  return root;
}
test('role slots cannot be reused, expanded or run in background', (t) => {
  const root = tmp(t),
    roles = Object.keys(roleConfig('L2'));
  const auth = (tool_name, tool_input) =>
    authorize(
      { tool_name, tool_input },
      root,
      { roles, model: 'hy4flash', edit: ['test.cjs'], read: ['test.cjs'] },
      root
    );
  assert(!auth('Agent', { subagent_type: 'adversary' }));
  assert(!auth('Agent', { subagent_type: 'builder', model: 'other' }));
  assert(!auth('Agent', { subagent_type: 'builder', run_in_background: true }));
  assert(auth('Agent', { subagent_type: 'builder' }));
  assert(!auth('Agent', { subagent_type: 'builder' }));
  assert(auth('Agent', { subagent_type: 'reviewer' }));
  assert(roleConfig('L3').adversary);
  assert(!auth('Edit', { file_path: '../test.cjs' }));
  assert(!auth('Read', { file_path: '../hidden.json' }));
  assert(auth('Bash', { command: 'node test.cjs' }));
  assert(!auth('Bash', { command: 'node test.cjs && echo extra' }));
});
const answers = require('../examples/team/reference.cjs');
tasks.forEach((task, i) =>
  test('external checks distinguish initial and correct candidates: ' + task.id, (t) => {
    const dir = p.join(tmp(t), 'case');
    prepare(task, dir);
    assert(verify(task, dir).some((c) => !c.pass));
    for (const [name, source] of Object.entries(answers[i]))
      fs.writeFileSync(p.join(dir, name), source);
    assert(verify(task, dir).every((c) => c.pass));
    for (const variant of require('../examples/team/mutations.cjs').variants(i).slice(1)) {
      for (const [file, source] of Object.entries(variant))
        fs.writeFileSync(p.join(dir, file), source);
      assert(verify(task, dir).some((c) => !c.pass));
    }
  })
);

test('paired runs require independent sessions, unchanged candidates and matching task sources', (t) => {
  const root = tmp(t),
    original = { ...process.env };
  t.after(() => {
    process.env = original;
  });
  for (const k of [
    'OPENAI_API_KEY',
    'CODEX_API_KEY',
    'CODEBUDDY_API_KEY',
    'CODEBUDDY_AUTH_TOKEN',
    'ANTHROPIC_API_KEY',
  ])
    delete process.env[k];
  process.env.SKILL_EVAL_CODEBUDDY_HOME = root;
  const cli = p.join(root, 'node_modules/@tencent-ai/codebuddy-code');
  fs.mkdirSync(p.join(cli, 'bin'), { recursive: true });
  save(cli, 'package.json', { name: '@tencent-ai/codebuddy-code', version: '2.185.0' });
  save(
    cli,
    'bin/codebuddy',
    [
      "const fs=require('fs'),assert=require('node:assert/strict');",
      "const skill=fs.existsSync('.codebuddy');",
      "assert(!process.argv.join(' ').includes('checks'));",
      "if(skill)fs.writeFileSync('solution.cjs'," +
        JSON.stringify(answers[0]['solution.cjs']) +
        ');',
      "console.log(JSON.stringify({type:'result',session_id:process.cwd(),is_error:false,result:'done',usage:{input_tokens:4,output_tokens:1}}));",
    ].join('\n')
  );
  const skill = p.join(root, 'demo');
  fs.mkdirSync(skill);
  save(skill, 'SKILL.md', '---\nname: demo\ndescription: fixture\n---\n# Demo');
  const run = (name, args) => {
    const dir = p.join(root, name);
    fs.mkdirSync(dir);
    save(dir, 'result.json', { command: 'pf', ...dispatch(args, dir) });
    return dir;
  };
  const team = (s) => [
    'team',
    p.resolve(__dirname, '../examples/team/tasks.json'),
    'copy',
    s,
    '--model',
    'hy4flash',
  ];
  const a = run('a', team('-')),
    b = run('b', team(skill));
  const result = json(p.join(run('pair', ['team-compare', a, b]), 'result.json'));
  assert.equal(result.baseline.passed, 0);
  assert.equal(result.candidate.passed, 1);
  assert.equal(result.candidate.loaded, 0);
  assert.equal(result.candidate.tokens, 5);
  const a2 = run('a2', team('-')),
    b2 = run('b2', team(skill));
  const study = json(p.join(run('study', ['team-study', a, b, '--round', b2, a2]), 'result.json'));
  assert.equal(study.rounds, 2);
  assert.equal(study.candidate.passed, 2);
  assert.equal(study.baseline.tokens, 10);
  assert.equal(study.baseline.cost.main, null);
  assert.throws(() => run('partial', ['team-study', a, b, '--round', a2]), /缺题/);
  assert.throws(() => run('reused', ['team-study', a, b, '--round', a, b]), /重复会话/);
  assert.throws(() => run('repeat', ['team-compare', b, b]), /重复会话/);
  fs.appendFileSync(p.join(a, 'case-1/workspace/solution.cjs'), ' ');
  assert.throws(() => run('damaged', ['team-compare', a, b]), /候选已改变/);
});
