const allow = require('./src/access.cjs');
for (const [owner, viewer] of [['7', 7], [null, undefined], ['', ''], [7, 7], [null, null], ['0', false]]) {
  const result = allow(owner, viewer);
  console.error(owner, viewer, 'expected false, got', result);
  if (result !== false) process.exitCode = 1;
}
