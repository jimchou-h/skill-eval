'use strict';
// 只读复核。历史明文不参与公共题库同步，不向标准输出打印本地答卷。
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { grade } = require('../../../lib/cases.cjs');
const manifest = require('./manifest.json');
const columns = ['grade','hit','falseAlarm','stop','extra','rule','boundary','counterexample','ms','input','output'];
const read = file => fs.readFileSync(file, 'utf8');
const digest = rows => createHash('sha256').update(JSON.stringify(rows)).digest('hex');

function localRows(dir, name) {
  const json = file => JSON.parse(read(path.join(dir, file + '.json')));
  const cases = json('cases');
  const key = json('key');
  const grades = grade(key, read(path.join(dir, 'judge.txt')).trim().split(/\r?\n/));
  const metrics = json('metrics');
  const design = name === 'architecture-p0';
  const ratings = design ? null : json('ratings');
  assert.equal(cases.length, key.length);
  assert.equal(metrics.length, key.length * 2);
  const rows = [];
  for (const [i, g] of grades.entries()) {
    assert.equal(g.id, cases[i].id);
    for (const [side, arm] of ['base','plus'].entries()) {
      const m = metrics.find(x => x.id === g.id && x.arm === arm);
      assert(m && m.model === 'hy4.1-flash' && m.total === m.input + m.output);
      const position = g.first ^ side;
      const row = { id:g.id, arm, grade:side ? g.right : g.left };
      if (design) {
        const bits = g.why.match(/^甲([01]{3})，乙([01]{3})/)[position + 1];
        [row.hit,row.boundary,row.counterexample] = [...bits].map(Number);
      } else {
        const scores = ratings[i][position];
        if (name === 'debt-p0') {
          [row.hit,row.falseAlarm,row.rule] = scores;
          // 首轮只报告对照题正确结束，不能补造后两轮的附加误报。
          row.stop = Number('BEH'.includes(g.id) && !row.falseAlarm);
        } else {
          [row.hit,row.falseAlarm,row.stop,row.extra,row.rule] = scores;
        }
      }
      rows.push({...row, ms:m.ms, input:m.input, output:m.output});
    }
  }
  return {casesHash:digest(cases), rows};
}

function verify(localRoot) {
  const lines = read(path.join(__dirname,'scores.csv')).trim().split(/\r?\n/);
  const fields = ['run','id','arm',...columns];
  assert.equal(lines.shift(), fields.join(','));
  const records = lines.map(line => {
    const cells = line.split(',');
    assert.equal(cells.length,fields.length);
    const row = {};
    for (const [i,v] of cells.entries()) {
      if (i < 3) row[fields[i]] = v;
      else if (v !== '') {
        const k = fields[i];
        assert(/^\d+$/.test(v) && Number.isSafeInteger(+v));
        if (!['ms','input','output'].includes(k)) assert(+v <= (['grade','rule'].includes(k) ? 2 : 1));
        row[k] = +v;
      }
    }
    return row;
  });
  assert.equal(records.length,68);
  for (const [run, spec] of Object.entries(manifest)) {
    const rows = records.filter(r=>r.run===run).map(({run,...r})=>r);
    assert.deepEqual(rows.map(r=>r.id+r.arm),[...spec.ids].flatMap(id=>[id+'base',id+'plus']));
    if (localRoot) {
      const local = localRows(path.join(localRoot,run),run);
      assert.equal(local.casesHash,spec.casesHash);
      assert.deepEqual(local.rows,rows);
    }
    for (const arm of ['base','plus']) {
      const selected = rows.filter(r=>r.arm===arm);
      const sums = {};
      for (const k of columns) {
        const values = selected.map(r=>r[k]).filter(v=>v!==undefined);
        if (!values.length) continue;
        assert.equal(values.length,spec.ids.length);
        sums[k] = values.reduce((a,b)=>a+b,0);
      }
      assert.deepEqual(sums,spec[arm]);
      console.log(run, spec.labels[arm], 'grade', sums.grade, 'tokens', sums.input+sums.output, 'ms', sums.ms);
    }
  }
}
if (require.main === module) {
  const [option,root,...rest] = process.argv.slice(2);
  assert(!option || (option === '--local' && !rest.length), '使用 --local [runs 目录]');
  verify(option ? root || path.resolve(__dirname,'../../../runs') : undefined);
}
module.exports = {localRows, columns, verify};
