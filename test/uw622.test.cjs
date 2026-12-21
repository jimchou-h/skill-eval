'use strict';
const assert = require('node:assert/strict'),
  test = require('node:test');
const cost = require('../suites/uw/collect622.cjs');
const suite = require('../suites/uw/paired622.cjs');
test('逐轮事件和探针交接必须与冻结材料匹配', () => {
  const data = require('../suites/uw/comparison622.json');
  const evidence = structuredClone(require('../suites/uw/evidence622.json'));
  suite.verifyEvidence(data, evidence);
  evidence.checked[0].blocked = false;
  assert.throws(() => suite.verifyEvidence(data, evidence));
  evidence.checked[0].blocked = true;
  Object.values(evidence.events)[0].at(-1).usage.input_tokens++;
  assert.throws(() => suite.verifyEvidence(data, evidence));
});
test('样例验收要求真实失败位置与完整输入', () => {
  const x = {
    entry: 'readDevices',
    rows: [{ sn: 'a', note: 'a,b' }, {}, { sn: 'b' }],
    accepted: ['a', 'b'],
    failed: [2],
  };
  assert(cost.accept(JSON.stringify(x)));
  assert(!cost.accept(JSON.stringify({ ...x, failed: [1] })));
  assert(!cost.accept('ok'));
});
test('用量不全和重复会话被识别', () => {
  assert.throws(() => cost.parse([]));
  assert.throws(() => suite.verify({}));
});
test('无独立证据或必测不全时不能放行', () => {
  const row = {
    public: '8/8',
    hidden: '7/7',
    redGreen: '7/7',
    build: '11/11',
    protected: true,
    probeStatus: 1,
  };
  assert(suite.complete(row, []));
  assert(!suite.complete(row, ['T4']));
  assert(!suite.complete({ ...row, redGreen: '6/7' }, []));
  assert(!suite.complete({ ...row, protected: false }, []));
});
test('完整配对的来源、任务归属、实作与裁决不可混用', () => {
  const data = require('../suites/uw/comparison622.json');
  const verified = suite.verify(data);
  assert.equal(verified.field.rows.length, 18);
  assert.equal(verified.batch.rows.length, 87);
  for (const mutate of [
    (x) => x.identities.reverse(),
    (x) => (x.field.rounds[0][1][0].session = x.field.rounds[0][0][0].session),
    (x) => (x.labs[0][0].row.hidden = '0/7'),
    (x) => (x.labs[0][0].files['report.txt'] += ' !'),
    (x) => x.labs[0][0].gaps.push('missing'),
    (x) => x.batch.ballots.pop() && x.batch.ballots.pop(),
    (x) => x.impact.pop(),
    (x) => (x.costs[1][1].executor.usage = x.pilot[0][0].executor.usage),
  ]) {
    const changed = structuredClone(data);
    mutate(changed);
    assert.throws(() => suite.verify(changed));
  }
});
