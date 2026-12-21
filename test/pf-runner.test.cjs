'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runLive } = require('../lib/pf-runner.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-eval-pf-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const out = path.join(root, 'run');
  const skillDir = path.join(root, 'source');
  const runtime = path.join(root, 'runtime');
  const files = {
    'node_modules/node-win-x64/bin/node.exe': '',
    'node_modules/promptfoo/package.json': '{"bin":{"promptfoo":"dist/main.js"}}',
    'node_modules/promptfoo/dist/main.js': '',
    'node_modules/@openai/codex-sdk/package.json': '{}',
    'node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe': '',
  };
  fs.mkdirSync(out);
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(runtime, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  fs.mkdirSync(path.join(skillDir, 'references', 'nested'), { recursive: true });
  fs.writeFileSync(
    path.join(skillDir, 'SKILL.md'),
    '---\nname: example-skill\ndescription: example\n---\n'
  );
  fs.writeFileSync(path.join(skillDir, 'PROMPT.md'), 'prompt');
  fs.writeFileSync(path.join(skillDir, 'references', 'guide.md'), 'guide');
  fs.writeFileSync(path.join(skillDir, 'references', 'notes.txt'), 'private');
  fs.writeFileSync(path.join(skillDir, 'references', 'nested', 'private.md'), 'private');
  fs.writeFileSync(path.join(skillDir, 'test-prompts.json'), '["private"]');
  const config = {
    providers: [{ id: 'openai:codex-sdk:gpt-6.2-sol', config: { working_dir: 'ignored' } }],
    prompts: ['{{request}}'],
    tests: [
      { description: 'one', vars: { request: 'question' }, assert: [{ type: 'regex', value: 'yes' }] },
    ],
    tracing: { enabled: true },
  };
  const saved = {};
  for (const key of ['SKILL_EVAL_PF_HOME', 'OPENAI_API_KEY', 'CODEX_API_KEY']) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  process.env.SKILL_EVAL_PF_HOME = runtime;
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  return { out, config, skillDir, runtime };
}

function rawResult(errors = 0) {
  return {
    results: {
      stats: { successes: 0, failures: errors ? 0 : 1, errors },
      results: [
        {
          success: false,
          failureReason: errors ? 2 : 1,
          error: errors ? 'connection failed' : 'assertion failed',
          response: errors ? { error: 'connection failed' } : { output: 'no' },
        },
      ],
    },
  };
}

test('uses the pinned CLI and copies only the allowed skill documents into the working directory', (t) => {
  const input = fixture(t);
  const spawn = t.mock.method(childProcess, 'spawnSync', (node, args, options) => {
    const [bin, command] = args;
    const readArg = (flag) => args[args.indexOf(flag) + 1];
    assert.equal(node, path.join(input.runtime, 'node_modules', 'node-win-x64', 'bin', 'node.exe'));
    assert.equal(bin, path.join(input.runtime, 'node_modules', 'promptfoo', 'dist', 'main.js'));
    assert.equal(command, 'eval');
    assert.equal(readArg('--max-concurrency'), '2');
    assert(args.includes('--no-cache'));
    assert(args.includes('--no-share'));
    assert.equal(options.env.PROMPTFOO_DISABLE_TELEMETRY, '1');
    assert.equal(options.env.PROMPTFOO_DISABLE_SHARING, '1');
    assert.equal(options.env.PROMPTFOO_DISABLE_TEMPLATE_ENV_VARS, '1');
    assert.equal(options.env.PROMPTFOO_FAILED_TEST_EXIT_CODE, '100');
    assert(options.env.PROMPTFOO_CONFIG_DIR.startsWith(input.out + path.sep));
    const config = JSON.parse(fs.readFileSync(readArg('-c'), 'utf8'));
    const provider = config.providers[0].config;
    assert.equal(config.sharing, false);
    assert.equal(config.tracing.enabled, true);
    assert.deepEqual(config.tests, input.config.tests);
    assert.equal(provider.sandbox_mode, 'read-only');
    assert.equal(provider.approval_policy, 'never');
    assert.equal(provider.web_search_mode, 'disabled');
    assert.equal(provider.network_access_enabled, false);
    assert.equal(provider.persist_threads, false);
    assert.equal(provider.enable_streaming, true);
    assert.equal(provider.maxRetries, 0);
    assert.equal(options.cwd, input.runtime);
    assert(provider.working_dir.startsWith(input.out + path.sep));
    assert(path.isAbsolute(provider.codex_path_override));
    assert.deepEqual(fs.readdirSync(provider.working_dir), ['.agents']);
    const copied = path.join(provider.working_dir, '.agents', 'skills', 'example-skill');
    assert.deepEqual(fs.readdirSync(copied).sort(), ['PROMPT.md', 'SKILL.md', 'references']);
    assert.deepEqual(fs.readdirSync(path.join(copied, 'references')), ['guide.md']);
    assert.equal(fs.readFileSync(path.join(copied, 'references', 'guide.md'), 'utf8'), 'guide');
    fs.writeFileSync(readArg('-o'), JSON.stringify(rawResult()));
    return { status: 100 };
  });
  const first = runLive(input);
  const second = runLive(input);
  assert.equal(spawn.mock.callCount(), 2);
  assert.notEqual(first, second);
  assert(first.startsWith(input.out + path.sep));
  assert.deepEqual(JSON.parse(fs.readFileSync(first)), rawResult());
  assert.equal(input.config.providers[0].config.working_dir, 'ignored');
});

test('rejects a paid credential or an escaping skill before spawning', (t) => {
  const input = fixture(t);
  const spawn = t.mock.method(childProcess, 'spawnSync');
  process.env.OPENAI_API_KEY = 'paid-test-key';
  assert.throws(() => runLive(input), /OPENAI_API_KEY/);
  delete process.env.OPENAI_API_KEY;
  input.config.providers[0].config.apiKey = 'paid-test-key';
  assert.throws(() => runLive(input), /apiKey/);
  delete input.config.providers[0].config.apiKey;
  fs.writeFileSync(path.join(input.skillDir, 'SKILL.md'), '---\nname: ../escape\n---\n');
  assert.throws(() => runLive(input), /name/);
  fs.writeFileSync(path.join(input.skillDir, 'SKILL.md'), '---\nname: example-skill\n---\n');
  const references = path.join(input.skillDir, 'references');
  const lstat = fs.lstatSync;
  // Windows runners can disallow creating junctions. Simulate the lstat result for a link.
  t.mock.method(fs, 'lstatSync', (file, options) =>
    file === references ? { isDirectory: () => false, isSymbolicLink: () => true } : lstat(file, options)
  );
  assert.throws(() => runLive(input), /references/);
  assert.equal(spawn.mock.callCount(), 0);
});

test('rejects process failures, missing output, and provider errors', (t) => {
  const input = fixture(t);
  const spawn = t.mock.method(childProcess, 'spawnSync', () => ({ status: 2 }));
  assert.throws(() => runLive(input), /退出.*2/);
  spawn.mock.mockImplementation(() => ({ status: 0 }));
  assert.throws(() => runLive(input), /结果/);
  spawn.mock.mockImplementation((_node, args) => {
    fs.writeFileSync(args[args.indexOf('-o') + 1], JSON.stringify(rawResult(1)));
    return { status: 100 };
  });
  assert.throws(() => runLive(input), /执行错误/);
});

test('rejects Promptfoo file and package directives in ordinary case text', (t) => {
  const input = fixture(t);
  const spawn = t.mock.method(childProcess, 'spawnSync', () => ({ status: 2 }));
  const row = input.config.tests[0];
  row.vars.request = 'file://../outside.md';
  assert.throws(() => runLive(input), /外部引用/);
  row.vars.request = 'question';
  row.assert[0].value = 'file://../outside.md';
  assert.throws(() => runLive(input), /外部引用/);
  row.assert[0].value = 'package:some-package:exportedFunction';
  assert.throws(() => runLive(input), /外部引用/);
  assert.equal(spawn.mock.callCount(), 0);
});
