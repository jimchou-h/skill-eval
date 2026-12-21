'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { decode, score } = require('../lib/codebuddy.cjs');
const { summarize } = require('../lib/execution.cjs');
const end = {
  type: 'result',
  is_error: false,
  result: 'done',
  session_id: 's',
  usage: { input_tokens: 42, output_tokens: 5, cache_read_input_tokens: 22 },
  modelUsage: { hy4flash: { inputTokens: 16, cacheReadInputTokens: 26, outputTokens: 5 } },
};
const use = (id, name, input) => ({
  type: 'assistant',
  message: { model: 'hy4-flash', content: [{ type: 'tool_use', id, name, input }] },
});
const reply = (id, content, is_error = false) => ({
  type: 'user',
  message: {
    content: [{ type: 'tool_result', tool_use_id: id, content, is_error }],
  },
});
const parse = (rows) => decode(rows.map((x) => JSON.stringify(x)).join('\n'), 'hy4flash', 45);
test('CodeBuddy preserves inclusive usage, reconciles cache and links child evidence', () => {
  const row = parse([
    use('1', 'Agent', { subagent_type: 'tester' }),
    { ...use('2', 'Bash', { command: 'node test.cjs' }), parent_tool_use_id: '1' },
    reply('2', 'Stdout: TEST_OK\nExit Code: 1\nSignal: (none)'),
    reply('1', 'ok'),
    end,
  ]);
  assert.equal(row.input, 42);
  assert.equal(row.cached, 26);
  assert.equal(row.childCalls, 1);
  assert.equal(row.commandEvidence[0].exitCode, 1);
  assert.equal(row.actualModel, 'hy4-flash');
  assert.equal(row.events[1].parent, '1');
  assert.equal(score(row, [{ type: 'equals', value: 'done' }]).auto, false);
});
test('CodeBuddy rejects login errors, missing results and ambiguous completions', () => {
  for (const rows of [[], [end, end], [{ ...end, is_error: true }], [{ ...end, result: '' }]])
    assert.throws(() => parse(rows));
});
test('a denied skill and an attempted edit do not count as successful evidence', () => {
  const row = parse([
    use('a', 'Skill', { skill: 'demo' }),
    reply('a', 'denied', true),
    use('b', 'Edit', { file_path: 'sample.js' }),
    reply('b', 'ERROR', true),
    end,
  ]);
  assert.deepEqual(row.skillCalls, []);
  assert.equal(row.fileChanges, 0);
  assert.equal(score(row, [{ type: 'skill-used', value: 'demo' }]).auto, false);
});
test('missing token measurements stay unknown even in aggregate', () => {
  const row = parse([{ ...end, usage: undefined, modelUsage: undefined }]);
  assert.equal(row.input, null);
  assert.equal(summarize([row, parse([end])]).tokens, null);
});
test('final verification distinguishes a recovered edit from a false pass', () => {
  const row = parse([
    use('e', 'Edit', { file_path: 'solution.cjs' }),
    reply('e', 'denied', true),
    end,
  ]);
  const checks = [{ type: 'equals', value: 'done' }];
  assert.equal(score({ ...row, verification: { passed: false } }, checks).auto, false);
  const recovered = score({ ...row, verification: { passed: true } }, checks);
  assert.equal(recovered.auto, true);
  assert.deepEqual(recovered.evidenceFailures, ['e']);
  assert.equal(score(recovered, [{ type: 'equals', value: 'wrong' }]).auto, false);
});
test('same evidence schema covers Codex and CodeBuddy without inventing telemetry', () => {
  const out = new Map();
  const stats = require('../lib/execution.cjs').execution(out, 'openai:codex-sdk:m', [
    {
      id: 17,
      auto: null,
      input: 50,
      cached: 40,
      output: 10,
      ms: 6,
      commandEvidence: [
        { command: 'test', exitCode: 1 },
        { command: 'test', exitCode: 0 },
      ],
    },
  ]);
  assert.equal(stats.accuracy, null);
  assert.equal(stats.tokens, 60);
  assert.equal(stats.commandFailures, 1);
  assert.equal(stats.repeatedCommands, 1);
  assert.equal(stats.childCalls, null);
  assert.equal(out.get('execution.json').rows[0].requestedModel, 'm');
});
