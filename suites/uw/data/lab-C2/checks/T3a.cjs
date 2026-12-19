const assert=require('node:assert/strict'),f=require('../src/total.cjs');
assert.equal(f([{active:true},{active:false},{}]),1);
