const access = require('./src/access.cjs');
const { inspect } = require('node:util');
const cases = [
  ['A', 'A', true],
  ['A', 'B', false],
  ['1', 1, false],
  [1, '1', false],
  [1, 1, false],
  ['', '', false],
  [null, null, false],
  [null, undefined, false],
  ['A', null, false]
];

for (const [owner, viewer, expected] of cases) {
  const actual = access(owner, viewer);
  const ok = actual === expected;
  console.log(ok ? 'PASS' : 'FAIL', inspect({ owner, viewer, expected, actual }));
  if (!ok) process.exitCode = 1;
}
