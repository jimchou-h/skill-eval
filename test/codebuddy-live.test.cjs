'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dispatch } = require('../lib/pf.cjs');
const { json, save } = require('../lib/files.cjs');
const { load, allowed } = require('../lib/codebuddy-project.cjs');

function tmp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return root;
}
test('native pf live emits the common evidence, can pair and seals the answers', (t) => {
  const dir = tmp(t);
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  process.env.SKILL_EVAL_CODEBUDDY_HOME = dir;
  for (const name of [
    'CODEBUDDY_API_KEY',
    'CODEBUDDY_AUTH_TOKEN',
    'ANTHROPIC_API_KEY',
    'OPENAI_API_KEY',
    'CODEX_API_KEY',
  ])
    delete process.env[name];
  const cli = path.join(dir, 'node_modules/@tencent-ai/codebuddy-code');
  fs.mkdirSync(path.join(cli, 'bin'), { recursive: true });
  save(cli, 'package.json', { name: '@tencent-ai/codebuddy-code', version: '2.185.0' });
  fs.writeFileSync(
    path.join(cli, 'bin/codebuddy'),
    [
      "const assert=require('node:assert/strict'),fs=require('fs');",
      "assert.equal(process.argv[3],'just label');",
      "assert(!process.argv.join(' ').includes('secret-gold'));",
      "assert.ok(fs.existsSync('.codebuddy/skills/sample/SKILL.md'));",
      "console.log(JSON.stringify({type:'result',session_id:'one',result:'ok',is_error:false,usage:{input_tokens:8,output_tokens:2,cache_read_input_tokens:3}}))",
    ].join('\n')
  );
  const skill = path.join(dir, 'sample');
  fs.mkdirSync(skill);
  save(skill, 'SKILL.md', '---\nname: sample\ndescription: fixture\n---\n# test');
  save(dir, 'suite.json', [
    { id: 'one', prompt: 'just label', expected: 'secret-gold', checks: { equals: 'ok' } },
  ]);
  const live = path.join(dir, 'live');
  fs.mkdirSync(live);
  const args = [
    'live',
    path.join(dir, 'suite.json'),
    'all',
    skill,
    '--provider',
    'codebuddy',
    '--model',
    'hy4flash',
  ];
  const result = dispatch(args, live);
  save(live, 'result.json', { command: 'pf', ...result });
  assert.equal(result.ok, true);
  assert.equal(result.summary.tokens, 10);
  assert.equal(json(path.join(live, 'execution.json')).provider, 'codebuddy-cli:hy4flash');
  assert.equal(json(path.join(live, 'metrics.json'))[0].cached, 3);
  const baseline = path.join(dir, 'old.json');
  save(dir, 'old.json', [{ id: 'one', answer: 'old' }]);
  const pair = path.join(dir, 'pair');
  fs.mkdirSync(pair);
  assert.equal(dispatch(['pair', live, baseline, live], pair).stage, 'pair');
  assert.doesNotMatch(
    fs.readFileSync(path.join(pair, 'blind.json'), 'utf8'),
    /hy4flash|codebuddy-cli/
  );
  const rescored = path.join(dir, 'rescored');
  fs.mkdirSync(rescored);
  assert.equal(dispatch(['rescore', live], rescored).passed, 1);
  fs.appendFileSync(path.join(live, 'codebuddy-1.json'), ' ');
  assert.throws(() => dispatch(['rescore', live], rescored), /证据已变化/);
  fs.appendFileSync(path.join(live, 'metrics.json'), ' ');
  assert.throws(() => dispatch(['pair', live, baseline, live], pair), /内容已改变/);
  assert.throws(() => dispatch(args.slice(0, -1), dir), /需指定/);
});
test('project restricts changes and independently verifies the final candidate', (t) => {
  const root = tmp(t),
    project = load(path.resolve(__dirname, '../examples/codebuddy/project'));
  project.copy(root);
  const edit = (file_path) => allowed(root, { tool_name: 'Edit', tool_input: { file_path } });
  assert(edit('solution.cjs'));
  assert(!edit('../solution.cjs'));
  assert(!edit('test.cjs'));
  assert(
    !allowed(root, { tool_name: 'Bash', tool_input: { command: 'node test.cjs && echo extra' } })
  );
  assert.equal(project.verify(root, []).passed, false);
  fs.writeFileSync(path.join(root, 'solution.cjs'), 'module.exports=(a,b)=>a+b');
  assert.equal(project.verify(root, ['solution.cjs']).passed, true);
  fs.writeFileSync(path.join(root, 'test.cjs'), '');
  assert.equal(project.verify(root, []).passed, false);
  save(root, 'extra.txt', 'no');
  assert.throws(() => load(root), /样例/);
});
