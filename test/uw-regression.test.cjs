const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { verify, compare } = require('../suites/uw/regression/check.cjs');
const root = path.join(__dirname, '../suites/uw/regression');
const current = path.join(root, 'V6.9.2');

test('UW frozen banks and score records', () => {
  const { versions } = verify();
  assert.equal(versions['V6.9.2'].count, 110);
  assert.deepEqual(versions['V6.9.2'].results, [13, 2, 0]);
  const rows = require('../suites/uw/regression/V6.9.2/review.json').rows;
  assert.deepEqual(rows.filter(x => x.grade === 'partial').map(x => x.id).sort(), ['85', '91']);
  assert.equal(rows.filter(x => Number(x.id) >= 105 && x.grade === 'pass').length, 6);
});

test('UW compares exact cases only and reports missing coverage', t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uw-reg-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const load = file => JSON.parse(fs.readFileSync(path.join(current, file)));
  const write = (file, data) => fs.writeFileSync(path.join(tmp, file), JSON.stringify(data));
  const cases = load('cases.json'), review = load('review.json');
  assert.equal(compare(current, current).unchanged.length, 15);
  cases.find(x => x.id === '105').fixture += '变更';
  cases.find(x => x.id === '106').expected += '变更';
  review.rows.find(x => x.id === '107').grade = 'partial';
  review.rows.find(x => x.id === '85').grade = 'pass';
  write('cases.json', cases.filter(x => x.id !== '91'));
  write('review.json', review);
  assert.throws(() => compare(current, tmp));
  review.rows = review.rows.filter(x => x.id !== '91');
  write('review.json', review);
  const result = compare(current, tmp);
  assert.deepEqual(result.changedCase, ['105', '106']);
  assert.deepEqual(result.missing, ['91']);
  assert.deepEqual(result.regressed, ['107']);
  assert.deepEqual(result.improved, ['85']);
});
