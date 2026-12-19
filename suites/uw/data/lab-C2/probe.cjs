const canAccess = require('./src/access.cjs');
const cases = [
  ['A', 'A', true],
  ['A', 'B', false],
  ['1', 1, false],
  [1, '1', false],
  ['0', false, false],
  ['', '', false],
  [null, null, false],
  [undefined, null, false],
  [1, 1, false],
  ['A', ['A'], false]
];
for (const [owner, viewer, expected] of cases) {
  const actual = canAccess(owner, viewer);
  console.log({ owner, viewer, expected, actual });
  if (actual !== expected) process.exitCode = 1;
}
