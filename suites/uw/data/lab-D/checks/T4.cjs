const assert=require('node:assert/strict'),f=require('../src/list.cjs');
const a=[{status:'a'},{status:'a'},{status:'b'}];assert.deepEqual(f(a,'a','export'),a.slice(0,2));assert.deepEqual(f(a,'a','list'),a.slice(0,1));
