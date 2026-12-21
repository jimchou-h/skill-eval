const { test } = require('node:test');
test('distinguishes assertion failures from inconsistent or unchecked errors', () => {
  const a = row(config.tests[0]),
    b = row(config.tests[1]);
  assert.throws(() => run([a, { ...b, error: 'timeout' }]));
  assert.throws(() => run([{ ...a, failureReason: 0 }, b]));
  assert.throws(() => run([{ ...a, failureReason: 1, error: 'timeout' }, b]));
});
test('listing a file or failing a command is not evidence of reading the skill', () => {
  const a = row(config.tests[0]);
  const command = {
    type: 'command_execution',
    command: 'ls SKILL.md',
    exit_code: 0,
    aggregated_output: 'SKILL.md',
  };
  a.response.raw = {
    items: [command, { ...command, exit_code: 1, aggregated_output: '# SKILL.md\nbody' }],
  };
  assert.deepEqual(
    run([a, row(config.tests[1])])[0].commandEvidence.map((c) => c.skillContent),
    [false, false]
  );
});
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { importResults } = require('../lib/pf-import.cjs');
const config = {
  providers: [{ id: 'p' }],
  tests: [
    { description: 'UW-1', vars: { request: 'q' }, assert: [{ type: 'regex', value: 'x' }] },
    { description: 'UW-2', vars: { request: 'r' }, assert: [] },
  ],
};
function row(t) {
  return {
    testCase: structuredClone(t),
    provider: { id: 'p' },
    response: {
      output: 'answer',
      raw: JSON.stringify({ items: [{ type: 'command_execution', command: 'ls' }] }),
      tokenUsage: { prompt: 3 },
      sessionId: 's',
    },
    traceId: 't',
    latencyMs: 4,
    success: !t.assert.length,
    gradingResult: {
      pass: !t.assert.length,
      componentResults: t.assert.map((a) => ({ assertion: a, pass: false })),
    },
  };
}
function run(rows,providerFailures) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-'));
  try {
    const file = path.join(dir, 'r.json');
    fs.writeFileSync(file, JSON.stringify({ results: { results: rows } }));
    return importResults({ config, files: [file],providerFailures });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
test('explicit recovery preserves provider errors separately and still checks the plan',()=>{
  const failures=[];
  const error={...row(config.tests[1]),response:{error:'usage limit'},failureReason:2};
  const rows=[row(config.tests[0]),error];
  assert.throws(()=>run(rows),/Provider error/);
  assert.equal(run(rows,failures).length,1);
  assert.equal(failures[0].id,'UW-2');
  assert.equal(failures[0].usage,null);
  assert.throws(()=>run([rows[0]],[]),/Missing results/);
  assert.throws(()=>run([...rows,error],[]),/duplicate/);
  assert.throws(()=>run([rows[0],{...error,vars:{request:'wrong'}}],[]),/Request mismatch/);
});
test('aligns rows and retains failed answers and missing usage', () => {
  const failed = row(config.tests[0]);
  failed.failureReason = 1;
  failed.error = failed.gradingResult.reason = 'Assertion failed';
  const a = run([row(config.tests[1]), failed]);
  assert.deepEqual(
    a.map((x) => x.description),
    ['UW-1', 'UW-2']
  );
  assert.equal(a[0].auto, false);
  assert.equal(a[1].auto, null);
  assert.equal(a[0].output, null);
  assert.equal(a[0].input, 3);
  assert.deepEqual(a[0].commands, ['ls']);
});
test('rejects duplicates, changed request, assertions, provider and errors', () => {
  for (const mutate of [
    (r) => (r.testCase.vars.request = 'wrong'),
    (r) => (r.testCase.assert[0].value = 'wrong'),
    (r) => (r.provider.id = 'other'),
    (r) => (r.response.error = 'bad'),
  ]) {
    const x = row(config.tests[0]);
    mutate(x);
    assert.throws(() => run([x, row(config.tests[1])]));
  }
  assert.throws(() => run([row(config.tests[0]), row(config.tests[0])]));
  assert.throws(() => run([row(config.tests[0])]));
});

test('rejects invocation failures and conflicting raw answers', () => {
  for (const mutate of [
    (r) => (r.failureReason = 2),
    (r) => (r.response.raw = JSON.stringify({ finalResponse: 'different' })),
  ]) {
    const x = row(config.tests[0]);
    mutate(x);
    assert.throws(() => run([x, row(config.tests[1])]));
  }
});
test('extracts evidence without command output', () => {
  const x = row(config.tests[0]);
  x.response.metadata = { skillCalls: [{ name: 'demo' }] };
  x.response.cost = 1;
  x.response.raw = JSON.stringify({
    finalResponse: 'answer',
    items: [
      {
        type: 'command_execution',
        command: 'cat SKILL.md',
        exit_code: 0,
        aggregated_output: '# SKILL.md\nbody',
      },
      { type: 'file_change' },
    ],
  });
  const a = run([x, row(config.tests[1])])[0];
  assert.deepEqual(a.skillCalls, ['demo']);
  assert.equal(a.fileChanges, 1);
  assert.equal(a.estimatedCost, 1);
  assert.deepEqual(a.commandEvidence, [{ command: 'cat SKILL.md', exitCode: 0, skillContent: true }]);
  assert.equal(a.spans, null);
});
