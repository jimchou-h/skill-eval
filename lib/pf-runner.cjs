'use strict';
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { json, read, save } = require('./files.cjs');

const codexProvider = 'openai:codex-sdk:gpt-6.2-sol';
const assertionExitCode = 100;

function runtimePaths() {
  const runtime =
    process.env.SKILL_EVAL_PF_HOME || path.join(__dirname, '..', 'integrations', 'promptfoo');
  const modules = path.resolve(runtime, 'node_modules');
  const node = path.join(modules, 'node-win-x64', 'bin', 'node.exe');
  const packageDir = path.join(modules, 'promptfoo');
  const codex = path.join(
    modules,
    '@openai',
    'codex-win32-x64',
    'vendor',
    'x86_64-pc-windows-msvc',
    'bin',
    'codex.exe'
  );
  const missing = () =>
    new Error(
      '缺少 Promptfoo Windows x64 运行环境，请在 integrations/promptfoo 执行 npm ci 或设置 SKILL_EVAL_PF_HOME'
    );
  for (const file of [
    node,
    codex,
    path.join(modules, '@openai', 'codex-sdk', 'package.json'),
    path.join(packageDir, 'package.json'),
  ]) {
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw missing();
  }
  const { bin } = json(path.join(packageDir, 'package.json'));
  const entry = typeof bin === 'string' ? bin : bin?.promptfoo;
  if (typeof entry !== 'string' || path.isAbsolute(entry)) throw missing();
  const promptfoo = path.resolve(packageDir, entry);
  const relative = path.relative(packageDir, promptfoo);
  if (
    relative.startsWith('..' + path.sep) ||
    !fs.statSync(promptfoo, { throwIfNoEntry: false })?.isFile()
  )
    throw missing();
  return { node, codex, promptfoo, root: path.dirname(modules) };
}

function checkCredentials(config, provider) {
  for (const values of [process.env, config.env, provider.env, provider.config?.cli_env]) {
    for (const [key, value] of Object.entries(values ?? {})) {
      if (/^(OPENAI_API_KEY|CODEX_API_KEY)$/i.test(key) && value) {
        throw new Error(`检测到 ${key}，实时评测需要已有 ChatGPT 登录`);
      }
    }
  }
  if (provider.config?.apiKey || provider.config?.apiKeyEnvar) {
    throw new Error('检测到 apiKey 或 apiKeyEnvar，实时评测需要已有 ChatGPT 登录');
  }
}

function inlineTests(tests) {
  const allowed = new Set([
    'equals',
    'contains',
    'not-contains',
    'regex',
    'skill-used',
    'not-skill-used',
  ]);
  return tests.map((row) => {
    const { description, vars, assert } = row;
    const request = vars?.request;
    if (typeof request !== 'string' || !Array.isArray(assert))
      throw new Error('Promptfoo 题面或断言格式无效');
    if (
      request.startsWith('file://') ||
      assert.some(({ value }) => /^(file:\/\/|package:)/.test(value))
    ) {
      throw new Error(`Promptfoo 题面或断言含外部引用 ${description}`);
    }
    if (assert.some(({ type, value }) => !allowed.has(type) || typeof value !== 'string')) {
      throw new Error(`Promptfoo 不支持该实时断言 ${description}`);
    }
    return {
      description,
      vars: { request },
      assert: assert.map(({ type, value }) => ({ type, value })),
    };
  });
}

function isolatedSkill(skillDir) {
  const root = path.resolve(skillDir);
  if (!fs.lstatSync(root, { throwIfNoEntry: false })?.isDirectory())
    throw new Error('技能目录无效 ' + root);
  const document = (relative, required = false) => {
    const source = path.join(root, relative);
    const info = fs.lstatSync(source, { throwIfNoEntry: false });
    if (!info && !required) return false;
    if (!info?.isFile()) throw new Error('需要普通技能文件 ' + relative);
    return true;
  };
  document('SKILL.md', true);
  const header = read(path.join(root, 'SKILL.md')).match(/^---\r?\n([\s\S]+?)\r?\n---[ \t]*(?:\r?\n|$)/);
  const names = header ? [...header[1].matchAll(/^name:[ \t]*(.+)$/gm)] : [];
  const name = names.length === 1 && names[0][1].trim().replace(/^(['"])(.*)\1$/, '$2');
  if (
    !name ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(name)
  ) {
    throw new Error('SKILL.md 的 name 必须是有效的技能目录名');
  }
  const files = ['SKILL.md'];
  if (document('PROMPT.md')) files.push('PROMPT.md');
  const references = path.join(root, 'references');
  const referenceDir = fs.lstatSync(references, { throwIfNoEntry: false });
  if (referenceDir) {
    if (!referenceDir.isDirectory()) throw new Error('references 必须是普通目录');
    for (const entry of fs.readdirSync(references, { withFileTypes: true })) {
      if (!entry.name.endsWith('.md') || entry.isDirectory()) continue;
      const relative = path.join('references', entry.name);
      document(relative, true);
      files.push(relative);
    }
  }
  return { root, name, files };
}

function checkEvaluation(resultFile, expectedRows) {
  let evaluation;
  try {
    evaluation = json(resultFile)?.results;
  } catch (cause) {
    throw new Error('Promptfoo 结果缺失或 JSON 无效 ' + resultFile, { cause });
  }
  const rows = evaluation?.results;
  if (!Array.isArray(rows) || rows.length !== expectedRows)
    throw new Error('Promptfoo 结果题数异常 ' + resultFile);
  const error = rows.find((row) => row?.failureReason === 2 || row?.response?.error);
  if (evaluation.stats?.errors > 0 || error) throw new Error('Promptfoo 执行错误，见 ' + resultFile);
  if (
    evaluation.stats?.errors !== 0 ||
    rows.some(
      (row) =>
        typeof row?.success !== 'boolean' ||
        row.failureReason !== (row.success ? 0 : 1) ||
        typeof row.response?.output !== 'string' ||
        !row.response.output.trim()
    )
  ) {
    throw new Error('Promptfoo 结果缺少有效响应或断言结论 ' + resultFile);
  }
}

function runLive({ out, config, skillDir }) {
  const provider = config.providers?.[0];
  if (
    config.providers?.length !== 1 ||
    provider?.id !== codexProvider ||
    !Array.isArray(config.tests) ||
    !config.tests.length
  ) {
    throw new Error('实时评测需要一个 Codex SDK provider 和至少一道题');
  }
  checkCredentials(config, provider);
  const tests = inlineTests(config.tests);
  const { root, name, files } = isolatedSkill(skillDir);
  const runtime = runtimePaths();
  const runDir = fs.mkdtempSync(path.join(path.resolve(out), 'promptfoo-'));
  const cwd = path.join(runDir, 'workspace');
  const skill = path.join(cwd, '.agents', 'skills', name);
  for (const relative of files) {
    const destination = path.join(skill, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(root, relative), destination, fs.constants.COPYFILE_EXCL);
  }

  const configFile = path.join(runDir, 'config.json');
  const resultFile = path.join(runDir, 'result.json');
  const logFile = path.join(runDir, 'promptfoo.log');
  save(runDir, 'config.json', {
    description: config.description,
    prompts: ['{{request}}'],
    tests,
    sharing: false,
    tracing: { enabled: true },
    providers: [
      {
        id: codexProvider,
        config: {
          codex_path_override: runtime.codex,
          working_dir: cwd,
          model_reasoning_effort: 'low',
          sandbox_mode: 'read-only',
          approval_policy: 'never',
          web_search_mode: 'disabled',
          network_access_enabled: false,
          cli_config: { forced_login_method: 'chatgpt', model_provider: 'openai' },
          persist_threads: false,
          skip_git_repo_check: true,
          enable_streaming: true,
          maxRetries: 0,
        },
      },
    ],
  });
  const overrides = {
    PATH: [path.dirname(runtime.node), process.env.PATH].filter(Boolean).join(path.delimiter),
    PROMPTFOO_CONFIG_DIR: path.join(runDir, 'state'),
    PROMPTFOO_DISABLE_TELEMETRY: '1',
    PROMPTFOO_DISABLE_UPDATE: '1',
    PROMPTFOO_DISABLE_SHARING: '1',
    PROMPTFOO_DISABLE_REDTEAM_REMOTE_GENERATION: '1',
    PROMPTFOO_DISABLE_REMOTE_GENERATION: '1',
    PROMPTFOO_DISABLE_TEMPLATE_ENV_VARS: '1',
    PROMPTFOO_PASS_RATE_THRESHOLD: '100',
    PROMPTFOO_FAILED_TEST_EXIT_CODE: String(assertionExitCode),
    DO_NOT_TRACK: '1',
    NO_COLOR: '1',
  };
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !Object.hasOwn(overrides, key.toUpperCase()))
  );
  Object.assign(env, overrides);
  const args = [
    runtime.promptfoo,
    'eval',
    '-c',
    configFile,
    '--no-cache',
    '--no-share',
    '--no-progress-bar',
    '--no-table',
    '--max-concurrency',
    '2',
    '-o',
    resultFile,
  ];
  const log = fs.openSync(logFile, 'wx');
  let child;
  try {
    child = childProcess.spawnSync(runtime.node, args, {
      cwd: runtime.root,
      env,
      stdio: ['ignore', log, log],
      timeout: 900000,
    });
  } finally {
    fs.closeSync(log);
  }
  if (child.error)
    throw new Error(`Promptfoo 调用失败 ${child.error.message}，见 ${logFile}`, { cause: child.error });
  if (child.status !== 0 && child.status !== assertionExitCode) {
    throw new Error(`Promptfoo 异常退出 ${child.status ?? child.signal}，见 ${logFile}`);
  }
  checkEvaluation(resultFile, config.tests.length);
  return resultFile;
}

module.exports = { runLive, isolatedSkill, inlineTests };
