'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { lines, hash, save } = require('./files.cjs');

function collect(out, key, blind, args) {
  if (args[0] !== '--review')
    return { rows: require('./cases.cjs').grade(key, args.flatMap(lines)) };
  const files = args.slice(1);
  assert([2,3].includes(files.length), '双评需要两份完整评分和可选裁决');
  assert.equal(new Set(files.map(f=>fs.realpathSync(f))).size,files.length,'重复评分文件');
  const result = require('./version.cjs').combineVotes(key,files.map(lines),files.map(hash),true);
  if (result.rows) return result;
  const pending = new Set(result.disputed);
  save(out,'disputed.json',blind.filter(item=>pending.has(item.n)));
  return {...result,ok:false,stage:'pending',next:'仅裁决 disputed.json 中的原题号，追加裁决文件重跑'};
}
module.exports = {collect};
