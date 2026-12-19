'use strict';
const path = require('node:path');
const assert = require('node:assert/strict');
const files = require('../../lib/files.cjs');
const { grade, summarize, prompts } = require('../../lib/cases.cjs');
const data = (f) => path.join(__dirname, 'data', f);
const json = (f) => files.json(data(f));
const lines = (f) => files.lines(data(f));
function numbered(file, skip = 0) {
  const rows = lines(file)
    .slice(skip)
    .map((s) => {
      const m = s.match(/^(\d+)\s+(.+)$/);
      assert(m, file + ' 题号格式异常');
      return [+m[1], m[2]];
    });
  assert.equal(new Map(rows).size, rows.length, file + ' 重号');
  return new Map(rows);
}
function bank() {
  const all = json('oracle.json');
  for (const [prefix, file, offset, size] of [
    ['eval6/', 'transfer', 66, 12],
    ['eval61/', 'extra', 0, 6],
  ]) {
    const rubric = numbered(prefix + 'criteria.txt');
    const tasks = numbered(prefix + file + '.txt');
    assert.equal(rubric.size, size);
    assert.equal(tasks.size, size);
    for (const [i, prompt] of tasks) {
      assert.equal(i + offset, all.length + 1);
      assert(rubric.has(i));
      all.push({ id: i + offset, prompt, expected: rubric.get(i) });
    }
  }
  prompts(all);
  return all;
}
const rounds = [
  { dir: '', labels: ['V0', 'V5'], codes: ['A', 'B'], fields: ['A', 'B'], size: 66 },
  { dir: 'eval6/', labels: ['V0', 'V6'], codes: ['A', 'C'], fields: ['V0', 'V6'], size: 78 },
  { dir: 'eval61/', labels: ['V6', 'V6.1'], codes: ['C', 'D'], fields: ['V6', 'V61'], size: 110 },
];

function readKey({ dir, labels, fields, size }) {
  const mapping = json(dir ? dir + 'map.json' : 'mapping.json');
  return Array.from({ length: size }, (_, i) => {
    const n = i + 1,
      raw = mapping[n];
    if (dir === 'eval61/') return { n, id: raw.id, pass: raw.pass, first: labels.indexOf(raw.first) };
    const first = dir ? labels.indexOf('V' + raw) : fields.indexOf(raw);
    return { n, id: n, pass: 0, first };
  });
}

function answers(code, size) {
  const initial = numbered('route-' + code + '.txt');
  assert.equal(initial.size, 66);
  if (size > 66) {
    const sample = numbered(
      { A: 'eval6/sample0.txt', C: 'eval6/sample6.txt', D: 'eval61/sample61.txt' }[code]
    );
    assert.equal(sample.size, 12);
    for (const [id, text] of sample) initial.set(id + 66, text);
  }
  return [
    initial,
    ...(size === 110 ? [1, 2].map((p) => numbered('eval61/repeat-' + code + p + '.txt')) : []),
  ];
}

function replay(round, all, out) {
  const { dir, labels, codes, fields, size } = round;
  const key = readKey(round);
  const sides = codes.map((code) => answers(code, size));
  const judges = [1, 2, 3].map((i) => dir + 'blind/' + i);
  // Check the historical judge actually saw this prompt, rubric and answer order.
  const shown = new Map();
  for (const prefix of judges) {
    const file = prefix.slice(0, -1) + (dir ? 'pair' : 'group') + prefix.at(-1) + '.txt';
    const text = files.read(data(file)).replaceAll('\r\n', '\n').trim();
    for (const block of text.split(/\n\n(?=\d+ )/)) {
      const n = parseInt(block, 10);
      assert(!shown.has(n), '重复盲评题 ' + n);
      shown.set(n, block);
    }
  }
  assert.equal(shown.size, size);
  for (const { n, id, pass, first } of key) {
    const { prompt, fixture = '', expected } = all[id - 1];
    const q = n + ' ' + prompt + (id > 66 ? '' : (dir ? ' ' : '\n') + fixture);
    const pair = sides.map((a) => a[pass].get(id));
    assert(pair.every(Boolean), '缺答 ' + n);
    assert.equal(
      shown.get(n),
      [q, '标准 ' + expected, '甲 ' + pair[first], '乙 ' + pair[1 - first]].join('\n'),
      '历史盲评内容不符 ' + dir + n
    );
  }
  const votes = [1, 2, 3].flatMap((i) => lines(dir + 'blind/grade' + i + '.txt'));
  const rows = grade(key, votes),
    archived = json(dir + 'grades.json');
  assert.equal(archived.length, size);
  rows.forEach(({ n, id, pass, first, left, right, why }, i) => {
    const r = archived[i];
    assert.deepEqual(
      [n, id, pass, left, right, why, dir ? labels[first] : fields[first]],
      [r.n ?? r.id, r.id, r.pass ?? 0, r[fields[0]], r[fields[1]], r.why ?? r.comment, r.first],
      dir + ' 评分偏差 ' + n
    );
  });
  const initial = rows.filter((r) => !r.pass),
    title = labels.join('-');
  const groups = {};
  function group(label, subset) {
    groups[label] = summarize(subset);
  }
  group('56', initial.slice(0, 56));
  group('10', initial.slice(56, 66));
  group('66', initial.slice(0, 66));
  if (size > 66) {
    group('12', initial.slice(66));
    group('78', initial);
  }
  if (size === 110) {
    const focus = numbered('eval61/focus.txt');
    group(
      'old10',
      initial.filter((x) => focus.has(x.id))
    );
    group(
      'other68',
      initial.filter((x) => !focus.has(x.id))
    );
    group(
      'repeat20',
      rows.filter((x) => x.pass && focus.has(x.id))
    );
    group(
      'new12',
      rows.filter((x) => x.id >= 79)
    );
    for (const [name, old] of Object.entries(json('eval61/summary.json'))) {
      const { n, left, right, gain, loss } = groups[name];
      assert.deepEqual(
        { n, V6: left.counts, V61: right.counts, sum: [left.sum, right.sum], gain, loss },
        old,
        name
      );
    }
    const focusRows = [...numbered('eval61/repeat.txt')].map(([id, q]) => {
      const samples = rows.filter((r) => r.id === id);
      return {
        id,
        q,
        samples: samples.map((r) => ({ ...r, answers: sides.map((s) => s[r.pass].get(id)) })),
      };
    });
    files.save(out, 'focus.json', focusRows);
  }
  files.save(out, title + '.csv', files.csv(rows));
  files.save(out, title + '.json', { labels, groups, rows });
  return { title, pairs: size, initial: summarize(initial), groups };
}

function supplements(out) {
  const get = (m, id) => {
    assert(m.has(id), '缺少补测 ' + id);
    return m.get(id);
  };
  const probes = numbered('probes.txt', 1);
  const samples = ['A', 'A2', 'A3', 'B', 'B2', 'B3'].map((k) => numbered('probe-' + k + '.txt'));
  const stage = [...probes].map(([id, prompt]) => {
    const step = Math.floor(id / 10);
    return {
      id,
      prompt,
      baselineAndFinal: samples.map((s) => get(s, id)),
      before: get(numbered('pre-' + step + '.txt'), id),
      after: get(numbered('probe-V' + step + '.txt'), id),
    };
  });
  const retest = [...numbered('retest.txt')].map(([id, prompt]) => {
    const answers = {};
    for (const code of ['A', 'B', 'C']) {
      answers[code] = ['route-' + code, 'retest-' + code + '2', 'retest-' + code + '3'].map((f) =>
        get(numbered(f + '.txt'), id)
      );
    }
    return { id, prompt, answers };
  });
  assert.equal(stage.length, 15);
  assert.equal(retest.length, 10);
  files.save(out, 'supplement.json', { stage, retest });
}

function decisions(out) {
  const all = bank();
  files.save(out, 'cases.json', all);
  files.save(out, 'prompts.json', prompts(all));
  supplements(out);
  return rounds.map((round) => replay(round, all, out));
}
module.exports = { decisions, bank };
