const assert=require('node:assert/strict'),f=require('../src/trim.cjs');
assert.equal(f(' a  b '),'a b');
