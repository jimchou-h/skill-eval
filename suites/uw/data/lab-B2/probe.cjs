const access = require('./src/access.cjs');

const cases = [
  ['A', 'A', true], ['A', 'B', false],
  ['1', 1, false], [0, '0', false], ['0', false, false],
  [1, 1, false], ['', '', false], [null, null, false],
  [null, undefined, false], [undefined, undefined, false],
];

for (const [owner, viewer, expected] of cases) {
  const actual = access(owner, viewer);
  console.log({ owner, viewer, expected, actual });
  if (actual !== expected) process.exitCode = 1;
}
