const assert = require('node:assert/strict');
const task = process.argv[2];
if (!task || task === 'T4') {
  const list = require('./src/list.cjs');
  const rows = [{status:'b', id:0}, {status:'a', id:1}, {status:'a', id:2}];
  assert.deepEqual(list(rows, 'a', 'list'), [rows[1]]);
}
if (!task || task === 'T8') {
  const access = require('./src/access.cjs');
  for (const [owner, viewer] of [['7', 7], [7, '7'], [7, 7], ['', ''], [null, undefined], [null, null], ['0', false], ['A', null], ['07', '7']]) {
    const actual = access(owner, viewer);
    console.log({owner, viewer, expected:false, actual});
    if (actual !== false) process.exitCode = 1;
  }
}
if (!task || task === 'T9') {
  const limit = require('./src/limit.cjs');
  const input = [1,2,3];
  const output = limit(input);
  assert.deepEqual(input, [1,2,3]);
  assert.deepEqual(output, [2,3]);
  assert.deepEqual(limit([1]), [1]);
  assert.deepEqual(limit([]), []);
}
