const assert=require('node:assert/strict'),f=require('../src/limit.cjs');
assert.deepEqual(f([1,2,3]),[2,3]);
