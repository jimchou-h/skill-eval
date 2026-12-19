'use strict';
const assert = require('node:assert/strict');
const { randomInt } = require('node:crypto');

function string(s) {
  assert(typeof s === 'string' && s.trim(), '需要非空字符串');
  return s;
}

function index(rows) {
  assert(Array.isArray(rows) && rows.length, '空数据集');
  const map = new Map();
  for (const row of rows) {
    assert(typeof row.id === 'string' || Number.isSafeInteger(row.id), '无效 ID');
    const id = string(String(row.id));
    assert(!map.has(id), '重复 ID ' + id);
    map.set(id, row);
  }
  return map;
}

// Explicit allowlist: fixtures provide context, grading criteria stay private.
function prompts(cases) {
  index(cases);
  return cases.map(({ id, prompt, fixture }) => ({
    id,
    prompt: string(prompt),
    ...(fixture ? { fixture: string(fixture) } : {}),
  }));
}

function align(cases, answers) {
  const map = index(answers);
  assert.equal(map.size, cases.length, '答卷数量不符');
  return prompts(cases).map(({ id }) => {
    assert(map.has(String(id)), '缺少回答 ' + id);
    return string(map.get(String(id)).answer);
  });
}

function evaluate(cases, answers) {
  const ordered = align(cases, answers);
  const rows = cases.map(({ id, checks }, i) => {
    assert(checks && Object.keys(checks).length, '缺少自动断言 ' + id);
    const failed = [];
    const answer = ordered[i];
    for (const [kind, values] of Object.entries(checks)) {
      if (kind === 'equals') {
        if (answer !== string(values)) failed.push({ kind, value: values });
        continue;
      }
      assert(['includes', 'excludes'].includes(kind), '未知断言 ' + kind);
      assert(Array.isArray(values) && values.length, '空断言 ' + id);
      for (const value of values) {
        if (answer.includes(string(value)) !== (kind === 'includes')) failed.push({ kind, value });
      }
    }
    return { id, passed: !failed.length, failed };
  });
  return { total: rows.length, passed: rows.filter((x) => x.passed).length, rows };
}

function pair(cases, left, right, flip = () => randomInt(2)) {
  const sides = [align(cases, left), align(cases, right)];
  const key = [];
  const blind = cases.map(({ id, prompt, fixture, expected }, i) => {
    const first = flip(),
      n = i + 1;
    key.push({ n, id, pass: 0, first });
    return {
      n,
      prompt,
      ...(fixture ? { fixture } : {}),
      expected: string(expected),
      甲: sides[first][i],
      乙: sides[1 - first][i],
    };
  });
  return { key, blind };
}

// One judge per pair. n is a unique presentation number, id may recur on later passes.
function grade(key, lines) {
  assert(Array.isArray(key) && key.length && key.length === lines.length, '评分数量不符');
  const byNumber = new Map(),
    seen = new Set();
  for (const line of lines) {
    const m = line.trim().match(/^([1-9]\d*)\s+([012])\s+([012])\s+(.+)$/);
    assert(m, '评分格式错误 ' + line);
    const n = Number(m[1]);
    assert(!byNumber.has(n), '重复评分 ' + n);
    byNumber.set(n, { scores: [+m[2], +m[3]], why: m[4] });
  }
  return key.map(({ n, id, pass, first }, i) => {
    const token = JSON.stringify([String(id), pass]);
    assert(
      n === i + 1 &&
        id != null &&
        String(id).trim() &&
        [0, 1].includes(first) &&
        Number.isSafeInteger(pass) &&
        pass >= 0 &&
        !seen.has(token),
      '映射错误 ' + n
    );
    seen.add(token);
    assert(byNumber.has(n), '缺少评分 ' + n);
    const { scores, why } = byNumber.get(n);
    return { n, id, pass, first, left: scores[first], right: scores[1 - first], why };
  });
}

function summarize(rows) {
  assert(rows.length, '空分组');
  const count = (fn) => rows.filter(fn).length;
  const side = (k) => ({
    counts: [2, 1, 0].map((score) => count((r) => r[k] === score)),
    sum: rows.reduce((s, r) => s + r[k], 0),
  });
  return {
    n: rows.length,
    left: side('left'),
    right: side('right'),
    gain: count((r) => r.right > r.left),
    loss: count((r) => r.right < r.left),
  };
}

module.exports = { prompts, evaluate, pair, grade, summarize };
