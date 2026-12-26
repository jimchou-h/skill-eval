'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const { hash } = require('../../../lib/files.cjs');
const { prompts } = require('../../../lib/cases.cjs');

const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const levels = ['fail', 'partial', 'pass'];
function bank(file) {
  const cases = read(file);
  prompts(cases);
  for (const row of cases) assert.equal(typeof row.expected === 'string' && !!row.expected.trim(), true);
  return cases;
}

function sample(dir) {
  const cases = bank(path.join(dir, 'cases.json'));
  const { rows } = read(path.join(dir, 'review.json'));
  const scores = new Map(rows.map(row => [String(row.id), row]));
  assert.equal(scores.size, rows.length);
  assert.equal(scores.size, cases.length);
  return new Map(cases.map(item => {
    const id = String(item.id);
    const row = scores.get(id);
    assert(row && levels.includes(row.grade) && row.reason?.trim() && row.answer?.trim(), '缺少答卷或评分 ' + id);
    return [id, { item: { ...item, id }, grade: row.grade }];
  }));
}

function compare(left, right) {
  const a = sample(left), b = sample(right);
  const diff = { improved: [], unchanged: [], regressed: [], changedCase: [], missing: [], extra: [] };
  for (const [id, old] of a) {
    const next = b.get(id);
    if (!next) diff.missing.push(id);
    else if (!isDeepStrictEqual(old.item, next.item)) diff.changedCase.push(id);
    else {
      const delta = levels.indexOf(next.grade) - levels.indexOf(old.grade);
      diff[delta > 0 ? 'improved' : delta < 0 ? 'regressed' : 'unchanged'].push(id);
    }
  }
  for (const id of b.keys()) if (!a.has(id)) diff.extra.push(id);
  return diff;
}

function verify(root = __dirname) {
  const index = read(path.join(root, 'index.json'));
  for (const [version, entry] of Object.entries(index.versions)) {
    assert.match(version, /^V\d+(?:\.\d+){1,2}$/);
    const dir = path.join(root, version);
    assert.deepEqual(fs.readdirSync(dir).sort(), Object.keys(entry.sha256).sort(), version);
    for (const [name, digest] of Object.entries(entry.sha256)) {
      assert.equal(hash(path.join(dir, name)), digest, version + '/' + name);
      if (!name.endsWith('.paired.json')) continue;
      const { cases, grades, results, special } = read(path.join(dir, name));
      prompts(cases);
      prompts(special);
      assert.deepEqual(grades.map(x => x.id).sort(), cases.map(x => Number(x.id)).sort());
      for (const [i, result] of results.entries()) {
        const side = ['left', 'right'][i];
        assert.deepEqual([2, 1, 0].map(n => grades.filter(x => x[side] === n).length), result.counts);
        assert.equal(result.counts.reduce((s,n) => s+n), cases.length);
        assert.equal(special.filter(q => result.answers.find(a => a.id === q.id).answer === q.checks.equals).length, result.correct);
      }
    }
    const cases = bank(path.join(dir, 'test-prompts.json'));
    assert.equal(cases.length, entry.count);
    if (entry.results) {
      const rows = [...sample(dir).values()];
      const ids = new Set(cases.map(q => String(q.id)));
      assert(rows.every(row => ids.has(row.item.id)));
      assert.deepEqual(['pass', 'partial', 'fail'].map(g => rows.filter(r => r.grade === g).length), entry.results);
    }
  }
  assert(index.versions[index.baseline]?.results);
  return index;
}

if (require.main === module) {
  const [action = 'verify', target, other] = process.argv.slice(2);
  const index = verify();
  const resolve = value => Object.hasOwn(index.versions, value) ? path.join(__dirname, value) : path.resolve(value);
  if (action === 'compare' && target) {
    console.log(JSON.stringify(compare(resolve(other || index.baseline), resolve(target)), null, 2));
  } else if (action === 'verify') {
    if (target) {
      const file = path.join(target, 'test-prompts.json');
      assert.equal(hash(file), index.versions[index.baseline].sha256['test-prompts.json'], '全局题库与基线版本不一致');
    }
    console.log('已核对', Object.keys(index.versions).length, '版题库，基线', index.baseline);
  } else throw Error('verify [skill-dir] | compare <candidate-dir-or-version> [baseline-dir-or-version]');
}
module.exports = { compare, verify };
