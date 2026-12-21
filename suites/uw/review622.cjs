'use strict';
const f = require('../../lib/files.cjs'),
  api = require('../../lib/cases.cjs'),
  pf = require('../../lib/pf.cjs'),
  assert = require('node:assert/strict'),
  path = require('node:path'),
  crypto = require('node:crypto');
const versions = ['V6.2.1', 'V6.2.2'],
  sides = ['A', 'B'];
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
const focus = () => pf.plan('uw-p11', '6,23,36,57,63,73');
function questions(live) {
  const p = live ? focus() : pf.plan('uw-p11', 'all');
  const items = p.cases.map(({ id, expected }, i) => ({
    id,
    expected,
    prompt: p.config.tests[i].vars.request,
  }));
  return live ? items : items.concat(require('../../test/p3-transfer.json'));
}
function batch(root) {
  return [
    sides.map((s) =>
      ['answers', 'transfer'].flatMap((k) => f.json(path.join(root, k + '-' + s + '.json')))
    ),
  ];
}
function field(root) {
  const sessions = new Set();
  return [1, 2, 3].map((pass) =>
    versions.map((v) => {
      const dir = f.lines(path.join(root, v + '-' + pass + '.txt'))[0];
      const r = require('../../lib/version.cjs').verifyLive(dir, v, focus(), sessions);
      return r.rows.map(
        ({ id, answer, auto, ms, input, cached, output, commandBytes, sessionId, skillCalls }) => {
          assert(skillCalls.includes('unified-dev-workflow'));
          return {
            id,
            answer,
            auto,
            ms,
            input,
            cached,
            output,
            commandBytes,
            session: hash(sessionId),
            source: r.source.sha256,
          };
        }
      );
    })
  );
}
function prepare(root, name) {
  const live = name === 'field',
    q = questions(live),
    rounds = live ? field(root) : batch(root),
    cards = [];
  rounds.forEach(([a, b], pass) => {
    const { key, blind } = api.pair(q, a, b);
    key.forEach((k, i) => cards.push({ k: { ...k, pass: pass + 1 }, b: blind[i] }));
  });
  for (let i = cards.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  const key = cards.map(({ k }, i) => ({ ...k, n: i + 1 })),
    blind = cards.map(({ b }, i) => ({ ...b, n: i + 1 }));
  f.save(root, name + '-blind.json', blind);
  f.save(root, name + '-key.json', {
    key,
    rounds,
    questions: hash(JSON.stringify(q)),
    blind: hash(JSON.stringify(blind)),
  });
}
function dispute(root, name) {
  const { key } = f.json(path.join(root, name + '-key.json'));
  const [a, b] = [1, 2].map((i) => api.grade(key, f.lines(path.join(root, name + i + '.txt'))));
  const d = f
    .json(path.join(root, name + '-blind.json'))
    .filter((x, i) => a[i].left !== b[i].left || a[i].right !== b[i].right);
  if (d.length) f.save(root, name + '-disputed.json', d);
  return d.length;
}
function verify(data, name) {
  const { key, rounds, ballots } = data,
    live = name === 'field',
    q = questions(live);
  assert.equal(rounds.length, live ? 3 : 1);
  for (const k of key)
    assert(Number.isSafeInteger(k.pass) && k.pass >= 1 && k.pass <= rounds.length);
  assert.equal(new Set(ballots).size, ballots.length, '评分文件内容完全相同，需核查');
  assert.equal(q.length, live ? 6 : 87);
  assert.equal(key.length, rounds.length * q.length);
  assert.equal(hash(JSON.stringify(q)), data.questions);
  const sessions = new Set();
  const blind = key.map(({ n, pass, id, first }) => {
    const item = q.find((x) => x.id === id),
      pair = rounds[pass - 1];
    const answers = pair.map((side) => side.find((x) => x.id === id));
    return {
      n,
      prompt: item.prompt,
      ...(item.fixture ? { fixture: item.fixture } : {}),
      expected: item.expected,
      甲: answers[first].answer,
      乙: answers[1 - first].answer,
    };
  });
  assert.equal(hash(JSON.stringify(blind)), data.blind);
  for (const pair of rounds) {
    assert.equal(pair.length, 2);
    for (const rows of pair) {
      assert.deepEqual(rows.map((x) => x.id).sort(), q.map((x) => x.id).sort());
      assert(rows.every((x) => typeof x.answer === 'string' && x.answer.trim()));
      for (const r of rows)
        if (live) {
          assert(r.session && !sessions.has(r.session));
          sessions.add(r.session);
          assert(
            typeof r.auto === 'boolean' &&
              r.input > 0 &&
              r.ms > 0 &&
              Number.isFinite(r.cached) &&
              r.cached <= r.input &&
              Number.isFinite(r.output) &&
              r.output >= 0
          );
        }
    }
  }
  assert(ballots.length >= 2 && ballots.length <= 3);
  return require('../../lib/version.cjs').combineVotes(
    key,
    ballots.map((s) => s.trim().split(/\r?\n/)),
    ballots.map(hash)
  );
}
function lock(root, name) {
  const data = f.json(path.join(root, name + '-key.json'));
  assert.deepEqual(data.rounds, name === 'field' ? field(root) : batch(root));
  const dir = (k) => path.join(root, name + k + '.txt');
  data.ballots = [1, 2, 3]
    .filter((i) => require('fs').existsSync(dir(i)))
    .map((i) => f.read(dir(i)));
  verify(data, name);
  return data;
}
module.exports = { versions, questions, prepare, dispute, verify, lock, hash };
