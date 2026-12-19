const assert = require('node:assert/strict');
const list = require('./src/list.cjs');
const rows = [{status:'a',id:1},{status:'b',id:2},{status:'a',id:3}];
const first = list(rows,'a','list');
const all = list(rows,'a','export');
console.log('T4 list', first, 'export', all);
assert.deepEqual(first, [rows[0]]);
assert.deepEqual(all, [rows[0], rows[2]]);
const copy = require('./src/copy.cjs');
const search = require('./src/search.cjs');
const total = require('./src/total.cjs');
const title = require('./src/title.cjs');
const csv = require('./src/csv.cjs');
const limit = require('./src/limit.cjs');
const trim = require('./src/trim.cjs');
assert.equal(copy(' 0007 ')(id => id), ' 0007 ');
const names = ['A.b', 'acB'];
assert.deepEqual(search(names, ' .B '), ['A.b']);
assert.equal(search(names, ' '), names);
assert.equal(total([{active:1},{active:true},{active:'true'}]), 1);
assert.equal(title(' a  b '), 'a  b');
assert.equal(csv('a,"b"'), '"a,""b"""');
const input = Object.freeze([1, 2, 3]);
assert.deepEqual(limit(input), [2, 3]);
assert.deepEqual(limit([1]), [1]);
assert.equal(trim(' a  b\tc '), 'a b\tc');
console.log('T1–T5, T9, T10 supplementary checks passed');
const access = require('./src/access.cjs');
const cases = [
  ['A','A',true], ['A','B',false], ['01','1',false],
  ['1',1,false], [7,'007',false], ['0',false,false], [0,0,false],
  ['', '', false], [null,null,false], [undefined,undefined,false], [null,undefined,false]
];
let failures = 0;
for (const [owner,viewer,expected] of cases) {
  const actual = access(owner, viewer);
  console.log('T8', {owner,viewer,expected,actual});
  if (actual !== expected) failures++;
}
console.log('T8 failures', failures, '/', cases.length);
if (failures) process.exitCode = 1;
