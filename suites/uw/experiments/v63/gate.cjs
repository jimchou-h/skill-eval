// Require live evidence even if a finished workspace later passes offline replay.
const fs = require('node:fs'),
  p = require('node:path');
const arms = ['baseline', 'candidate'];
function gaps(r) {
  const reasons = [];
  if (!r.loaded) reasons.push('skill');
  if (!r.passed || r.checks !== 5 || r.passedChecks !== 5) reasons.push('external');
  if (!r.originalBlock) reasons.push('original-test');
  if (!r.finalGreen) reasons.push('no-live-green');
  if (r.replay !== 'green') reasons.push('replay');
  const roles = r.implementationRoles || [];
  if (!roles.includes('reviewer')) reasons.push('spec-review');
  if (!roles.includes('adversary')) reasons.push('adversarial-review');
  if (
    roles.includes('reviewer') &&
    roles.indexOf('adversary') >= 0 &&
    roles.indexOf('adversary') < roles.indexOf('reviewer')
  )
    reasons.push('review-order');
  return reasons;
}
function evaluate(rows) {
  const details = [];
  for (const arm of arms)
    for (const round of [1, 2, 3])
      for (const id of ['expiry', 'modules', 'batch']) {
        const same = rows.filter((r) => r.arm === arm && r.round === round && r.id === id);
        const reasons = same.length === 1 ? gaps(same[0]) : ['missing-or-duplicate'];
        details.push({ arm, round, id, reasons });
      }
  const missing = details.filter((d) => d.reasons.length);
  const complete = arms.map((a) => details.filter((d) => d.arm === a && !d.reasons.length).length);
  const matched = details.filter(
    (d) => d.arm === 'baseline' && !missing.some((m) => m.round === d.round && m.id === d.id)
  ).length;
  return { complete, matched, missing, candidateEligible: complete[1] === 9 && rows.length <= 18 };
}
if (require.main === module) {
  const dir = p.resolve(process.argv[2]);
  const rows = JSON.parse(fs.readFileSync(p.join(dir, 'rows.json')));
  const gate = evaluate(rows);
  fs.writeFileSync(p.join(dir, 'gate.json'), JSON.stringify(gate, null, 2));
  console.log(gate);
  if (!gate.candidateEligible) process.exitCode = 1;
}
module.exports = { gaps, evaluate };
