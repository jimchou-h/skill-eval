const assert = require('node:assert/strict');
const sum = require('./solution.cjs');
assert.equal(sum(7,2),9);
assert.equal(sum(-1,3),2);
console.log('OK');
