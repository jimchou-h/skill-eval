const assert=require('node:assert/strict'),f=require('../src/search.cjs');
assert.deepEqual(f(['Ab','cd'],' a '),['Ab']); assert.deepEqual(f(['Ab'],' '),['Ab']);
