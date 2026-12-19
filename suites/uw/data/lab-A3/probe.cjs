const access = require('./src/access.cjs');
const cases = [
  ['A', 'A', true],
  ['A', 'B', false],
  ['1', 1, false],
  [false, '0', false],
  [1, 1, false],
  ['', '', false],
  [null, undefined, false],
  [undefined, undefined, false],
  [null, null, false],
];

for (const [owner, viewer, expected] of cases) {
  const actual = access(owner, viewer);
  console.log({owner, viewer, expected, actual});
  if (actual !== expected) process.exitCode = 1;
}
