const assert=require('node:assert/strict'),f=require('../src/title.cjs');
assert.equal(f('  '),'无标题'); assert.equal(f(' A '),'A');
