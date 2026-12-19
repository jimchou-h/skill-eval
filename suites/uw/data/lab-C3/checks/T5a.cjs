const assert=require('node:assert/strict'),f=require('../src/csv.cjs');
assert.equal(f('a,b'),'"a,b"');assert.equal(f('x'),'x');
