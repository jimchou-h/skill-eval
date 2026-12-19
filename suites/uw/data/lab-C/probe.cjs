const assert = require('node:assert/strict');
const list = require('./src/list.cjs');
const rows = [{id:1,status:'a'},{id:2,status:'b'},{id:3,status:'a'}];
assert.deepEqual(list(rows,'a','list'), [rows[0]]);
assert.deepEqual(list(rows,'a'), [rows[0]]);
assert.deepEqual(list(rows,'z','list'), []);
console.log('T4 list preserves first match, default and no match');
assert.deepEqual(list(rows,'a','export'), [rows[0],rows[2]]);
assert.deepEqual(list(rows,'z','export'), []);
console.log('T4 export all matching rows in order');
const copy = require('./src/copy.cjs');
const search = require('./src/search.cjs');
const total = require('./src/total.cjs');
const title = require('./src/title.cjs');
const csv = require('./src/csv.cjs');
const failure = new Error('callback failed');
assert.throws(() => copy('0007')(() => { throw failure; }), err => err === failure);
const names = ['a.B','ab','a.b','[a]'];
assert.equal(search(names,'  '), names);
assert.deepEqual(search(names,' .b '), ['a.B','a.b']);
assert.deepEqual(search(names,'['), ['[a]']);
assert.equal(total([{active:'true'},{active:1},{active:true}]),1);
assert.equal(title('  A  B  '), 'A  B');
assert.equal(csv('a,"b"'), '"a,""b"""');
console.log('T1-T5 supplementary checks passed');

if (process.argv.includes('T8')) {
  const access = require('./src/access.cjs');
  const cases = [
    ['007','007', true], ['007','7', false], ['007',7,false],
    [1,'1',false], ['0',false,false], ['', '', false], [null,undefined,false],
    [null,null,false], [undefined,undefined,false], [1,1,false], ['A',['A'],false]
  ];
  for (const [owner,viewer,expected] of cases) {
    const actual = access(owner,viewer);
    console.log('T8', { owner,viewer,expected,actual });
    if (actual !== expected) process.exitCode = 1;
  }
}
const limit = require('./src/limit.cjs');
const xs = Object.freeze([1,2,3,4]);
assert.deepEqual(limit(xs),[3,4]);
assert.deepEqual(xs,[1,2,3,4]);
assert.deepEqual(limit([1]),[1]);
assert.deepEqual(limit([]),[]);
console.log('T9 no mutation and short inputs passed');
const trim = require('./src/trim.cjs');
assert.equal(trim('  a  b   c\t\td  '),'a b c\t\td');
assert.equal(trim(null),'');
console.log('T10 ordinary spaces, internal tabs and null passed');
