'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const { run } = require('../lib/behavior.cjs');

const at = (n) => new Date(1700000000000 + n * 1000).toISOString();
const row = (n, type, payload) => ({ timestamp: at(n), type, payload });
const msg = (n, type) => row(n, 'event_msg', { type });
const tool = (n, name, args, id = String(n)) =>
  row(n, 'response_item', {
    type: 'function_call',
    call_id: id,
    name,
    arguments: JSON.stringify(args),
  });
const reply = (n, id, data) =>
  row(n, 'response_item', {
    type: 'function_call_output',
    call_id: String(id),
    output: JSON.stringify(data),
  });
const usage = (n) => ({ input_tokens: n, cached_input_tokens: n / 2, output_tokens: 3 });
const token = (n, id, input = 10) =>
  row(n, 'token_usage_record', {
    response_id: id,
    usage: usage(input),
    model: 'private-data',
  });
const count = (n, total, last) =>
  row(n, 'event_msg', {
    type: 'token_count',
    info: { total_token_usage: usage(total), last_token_usage: usage(last) },
  });
function setup(t) {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'behavior-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  function add(id, events, meta = {}) {
    const file = path.join(dir, id + '.jsonl');
    fs.writeFileSync(
      file,
      [row(0, 'session_meta', { id, ...meta }), ...events]
        .map((x) => (typeof x === 'string' ? x : JSON.stringify(x)))
        .join('\n')
    );
  }
  return { dir, add, measure: (...args) => run(['root', '--dir', dir, ...args], new Map()) };
}

test('offline CLI selects native descendants, slices time, redacts logs and counts usage once', (t) => {
  const { dir, add } = setup(t);
  add('root', [
    msg(1, 'task_started'),
    token(2, 'a'),
    count(2, 10, 10),
    token(2, 'a'),
    tool(3, 'spawn_agent', { task_name: 'implement', fork_turns: 'none' }),
    reply(4, 3, { task_name: '/root/implement' }),
    tool(5, 'wait_agent', { timeout_ms: 60000 }),
    reply(65, 5, { timed_out: true }),
    token(66, 'b'),
    msg(75, 'task_complete'),
    token(77, 'later', 5000),
  ]);
  add(
    'dev',
    [
      msg(5, 'task_started'),
      token(7, 'c'),
      msg(8, 'task_complete'),
      msg(9, 'task_started'),
      token(10, 'd'),
      msg(13, 'task_complete'),
    ],
    { parent_thread_id: 'root', agent_path: '/root/implement' }
  );
  add('child', [token(7, 'e')], { source: { subagent: { thread_spawn: { parent_thread_id: 'dev' } } } });
  add('guard', [token(1, 'g')], { thread_source: 'guardian_review', parent_thread_id: 'root' });
  add('other', [token(5, 'x')]);
  add('late', [token(78, 'late')], { parent_thread_id: 'root' });
  const out = execFileSync(
    process.execPath,
    [
      path.resolve(__dirname, '../cli.cjs'),
      '--stdout',
      'p3',
      'behavior',
      'root',
      '--dir',
      dir,
      '--from',
      at(1),
      '--to',
      at(75),
    ],
    { cwd: dir, encoding: 'utf8' }
  );
  assert.doesNotMatch(out, /private-data|\/root\/implement/);
  const result = JSON.parse(out);
  assert.equal(result.sessions.length, 3);
  assert.equal(result.total.tokens, 65);
  assert.equal(result.total.uncached, 25);
  assert.equal(result.total.output, 15);
  assert.equal(result.wallClockMs, 74000);
  assert.equal(result.total.shortTimeouts, 1);
  assert.equal(result.total.waits, 1);
  assert.equal(result.total.continuations, 1);
  assert.equal(result.total.continuationTokens, 13);
  assert.equal(result.total.afterTimeoutInput, 10);
  assert.match(result.artifacts['report.md'], /续办/);
  assert.equal(fs.readdirSync(dir).length, 6);
});

test('legacy cumulative snapshots, repeated commands, early message and incomplete wait', (t) => {
  const { add, measure } = setup(t);
  const cmd = { cmd: 'do not run private-data' };
  add('root', [
    count(1, 10, 10),
    count(2, 10, 10),
    tool(3, 'exec_command', cmd),
    tool(4, 'exec_command', cmd),
    tool(5, 'wait_agent', { timeout_ms: 60000 }),
    reply(6, 5, { timed_out: false }),
    count(7, 20, 10),
    tool(8, 'wait_agent', { timeout_ms: 300000 }),
  ]);
  const r = measure('--from', at(2));
  assert.equal(r.total.tokens, 13);
  assert.equal(r.total.repeatedCalls, 1);
  assert.equal(r.total.waits, 2);
  assert.equal(r.total.timeouts, 0);
  assert.equal(r.total.unknownWaits, 1);
  assert.doesNotMatch(JSON.stringify(r), /private-data/);
});
test('missing child, usage and corrupt records stay visible', (t) => {
  const { add, measure } = setup(t);
  add('root', [
    tool(1, 'spawn_agent', { task_name: 'private-data' }),
    reply(2, 1, { task_name: '/root/private-data' }),
    '{private-data',
  ]);
  const r = measure();
  assert.equal(r.usage.complete, false);
  assert.equal(r.total.missingChildren, 1);
  assert.equal(r.total.invalidRows, 1);
  assert.equal(r.total.tokens, null);
  assert.doesNotMatch(JSON.stringify(r), /private-data/);
  assert.throws(() => measure('--from', at(3), '--to', at(2)));
  assert.throws(() => measure('--to', 'not-a-date'));
  assert.throws(() => measure('--oops', 'value'));
});

test('aborted requests are distinct from timeouts and short streaks stop at other calls', (t) => {
  const { add, measure, dir } = setup(t);
  const wait = (n, ms = 60000) => [
    tool(n, 'wait_agent', { timeout_ms: ms }),
    reply(n + 1, n, { timed_out: true }),
    token(n + 2, 'r' + n),
  ];
  add('root', [
    ...wait(1),
    ...wait(4),
    tool(7, 'exec_command', { cmd: 'do not run' }),
    ...wait(8),
    ...wait(11, 300000),
    tool(14, 'wait_agent', { timeout_ms: 60000 }),
    row(15, 'response_item', {
      type: 'function_call_output',
      call_id: '14',
      output: 'aborted before dispatch',
    }),
  ]);
  const r = measure();
  assert.equal(r.total.abortedWaits, 1);
  assert.equal(r.total.unknownWaits, 0);
  assert.equal(r.total.shortTimeouts, 3);
  assert.equal(r.total.maxShortStreak, 2);
  assert.equal(r.total.afterTimeoutUncached, 20);
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ ...r, ok: true }));
  const next = measure('--previous', dir, '--from', at(8));
  assert.equal(next.previous.tokens, 52);
  assert.equal(next.total.tokens, 26);
});
test('detects inconsistent counters, duplicate responses and missing parallel usage', (t) => {
  const { add, measure } = setup(t);
  add('root', [token(1, 'once'), token(2, 'once', 12)]);
  assert.throws(() => measure(), /冲突/);
  add('root', [token(1, 'once'), count(1, 12, 12)]);
  assert.equal(measure().usage.complete, false);
  add('root', [token(1, 'once')]);
  add('other', [msg(2, 'task_started')], { parent_thread_id: 'root' });
  assert.equal(measure().usage.complete, false);
  assert.equal(measure().total.tokens, 13);
});
test('recent lookup is read-only and exposes only candidate metadata', (t) => {
  const { add, dir } = setup(t);
  const id = '00000000-0000-0000-0000-000000000001';
  add(id, [row(3, 'event_msg', { type: 'task_complete', last_agent_message: 'private-data' })], {
    timestamp: at(1),
  });
  add('worker', [token(2, 'x')], { parent_thread_id: id });
  const args = ['--recent', '--dir', dir];
  assert.deepEqual(run(args, new Map()).candidates, [
    { id, started: at(1), children: 1, completed: [at(3)] },
  ]);
  assert.throws(() => run(args, dir), /stdout/);
});

test('partial last task does not confirm usage coverage, even with a complete first turn', (t) => {
  const { add, measure } = setup(t);
  add('root', [
    msg(1, 'task_started'),
    token(2, 'a'),
    msg(3, 'task_complete'),
    msg(4, 'task_started'),
    token(5, 'b'),
    msg(6, 'task_complete'),
  ]);
  assert.equal(measure('--to', at(5)).usage.complete, false);
  assert.equal(measure('--to', at(6)).usage.complete, true);
});
