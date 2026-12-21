'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { decision } = require('../lib/team-hook.cjs');
const { decode } = require('../lib/codebuddy.cjs');
const { profile } = require('../lib/team-cost.cjs');
test('only repeated green candidates get classified, missing fingerprints stay unknown', () => {
  const run = (candidate, parent, exitCode = 0) => ({
    command: 'node test.cjs',
    ok: true,
    candidate,
    parent,
    exitCode,
  });
  const events = [
    { id: 'a', role: 'builder', ok: true },
    { id: 'b', role: 'reviewer', ok: true },
    run('v1', 'a', 1),
    run('v1', 'a'),
    run('v2', 'a'),
    run('v2'),
    run('v2', 'b'),
    run('v2', 'b'),
  ];
  const m = profile({ events, decisions: [] });
  assert.deepEqual(
    [m.sameActor, m.independent, m.mainRepeat, m.testCalls, m.testFailures],
    [1, 1, 1, 6, 1]
  );
  assert.equal(profile({ events }).mainRepeat, null);
  assert.equal(profile({ events: events.concat(run(null)), decisions: [] }).sameActor, null);
  assert.equal(m.main, null);
});
test('permission decisions distinguish path, command, agent and model without expanding scope', () => {
  const cwd = __dirname,
    policy = { read: ['team.test.cjs'], edit: [], roles: ['builder'], model: 'hy4flash' };
  const why = (tool_name, tool_input) => decision({ tool_name, tool_input }, cwd, policy, cwd);
  assert.equal(why('Read', { file_path: path.join(cwd, 'team.test.cjs') }), null);
  assert.equal(why('Read', { file_path: '../team.test.cjs' }), 'outside-workspace');
  assert.equal(why('Edit', { file_path: 'team.test.cjs' }), 'read-only');
  assert.equal(why('Bash', { command: 'node test.cjs; echo' }), 'command');
  assert.equal(why('Agent', { subagent_type: 'other' }), 'role');
  assert.equal(why('Agent', { subagent_type: 'builder', model: 'other' }), 'model');
  assert.equal(why('Agent', { subagent_type: 'builder', run_in_background: true }), 'background');
});
test('usage and handoff evidence is linked by tool id without collecting prompt text', () => {
  const rows = [
    {
      type: 'assistant',
      message: {
        usage: { input_tokens: 10, output_tokens: 4 },
        content: [
          {
            type: 'tool_use',
            id: 't',
            name: 'Agent',
            input: { subagent_type: 'builder', prompt: 'sensitive' },
          },
        ],
      },
    },
    {
      type: 'assistant',
      parent_tool_use_id: 't',
      message: { usage: { input_tokens: 7, output_tokens: 1 }, content: [] },
    },
    {
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: 't', content: 'done' }] },
    },
    {
      type: 'result',
      is_error: false,
      result: 'ok',
      usage: { input_tokens: 17, output_tokens: 5 },
    },
  ];
  const parse = () => decode(rows.map((x) => JSON.stringify(x)).join('\n'), 'hy4flash', 1);
  const row = parse();
  assert.equal(row.breakdown.roles.builder.tokens, 8);
  assert.equal(row.breakdown.main.tokens, 14);
  assert.equal(row.events[0].sentChars, 9);
  assert.equal(row.events[0].replyChars, 4);
  assert(!JSON.stringify(row).includes('sensitive'));
  rows.at(-1).usage.input_tokens++;
  assert.equal(parse().breakdown, null);
});
