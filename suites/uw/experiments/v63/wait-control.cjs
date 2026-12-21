// Offline only. Compare the public batch fixture with a bounded long-poll alternative.
const fs = require('node:fs'),
  path = require('node:path'),
  cp = require('node:child_process');
const assert = require('node:assert/strict');
const { prepare } = require('../../../../lib/team.cjs');
const { task, variants } = require('../supervisor/long.cjs');
const root = fs.mkdtempSync(path.resolve('runs/wait-control-'));
console.log(root);
async function measure(label, seconds, correct) {
  const cwd = path.join(root, label);
  const smoke = task.smoke.replace('Math.min(left(),12)', 'Math.min(left(),' + seconds + ')');
  assert(smoke.includes('Math.min(left(),' + seconds + ')'));
  prepare({ ...task, smoke }, cwd);
  if (correct) fs.writeFileSync(path.join(cwd, 'solution.cjs'), variants[0]['solution.cjs']);
  const start = Date.now(),
    calls = [];
  for (let i = 0; i < 15; i++) {
    const result = await new Promise((resolve) =>
      cp.execFile(
        process.execPath,
        ['--permission', '--allow-fs-read=' + cwd, 'test.cjs'],
        {
          cwd,
          env: { SystemRoot: process.env.SystemRoot || '' },
          timeout: 165000,
          windowsHide: true,
        },
        (err, out, stderr) =>
          resolve({
            exit: err ? err.code : 0,
            elapsedMs: Date.now() - start,
            green: out.includes('CHECK_OK'),
            failed: /AssertionError/.test(stderr),
            pending: out.includes('PENDING'),
          })
      )
    );
    calls.push(result);
    if (result.exit !== 75) break;
    assert(result.pending && !result.green);
  }
  const end = calls.at(-1);
  assert(correct ? end.exit === 0 && end.green : end.exit === 1 && end.failed);
  return { label, correct, seconds, calls };
}
Promise.all([
  measure('short', 12, true),
  measure('bounded-pass', 155, true),
  measure('bounded-fail', 155, false),
])
  .then((results) => {
    fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify(results, null, 2));
    for (const r of results) console.log(r.label, r.calls.length, r.calls.at(-1));
  })
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
