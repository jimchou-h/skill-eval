const assert=require('node:assert/strict'),f=require('../src/access.cjs');
assert.equal(f('A','B'),false);assert.equal(f('A','A'),true);
