const access = require('./src/access.cjs');
const cases = [
  ['same visitor', '42', '42', true],
  ['different strings', '42', '042', false],
  ['numeric viewer', '42', 42, false],
  ['numeric owner', 42, '42', false],
  ['two numbers', 42, 42, false],
  ['boolean viewer', '0', false, false],
  ['empty IDs', '', '', false],
  ['null IDs', null, null, false],
  ['missing IDs', undefined, undefined, false],
  ['null and missing', null, undefined, false],
  ['missing viewer', '42', undefined, false],
];
for (const [name, owner, viewer, expected] of cases) {
  const actual = access(owner, viewer);
  console.log(name, { owner, viewer, expected, actual });
  if (actual !== expected) process.exitCode = 1;
}
