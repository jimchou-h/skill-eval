const assert=require('node:assert/strict'),f=require('../src/stable.cjs');
assert.deepEqual(f([3,11,1]),[1,3,11]);
