'use strict';

function metrics(rows, key) {
  let tp = 0,
    tn = 0,
    fp = 0,
    fn = 0;
  for (const row of rows) {
    const actual = row.score === 2;
    if (actual && row[key]) tp++;
    else if (!actual && !row[key]) tn++;
    else if (row[key]) fp++;
    else fn++;
  }
  const ratio = (n, d) => (d ? n / d : null);
  const accuracy = ratio(tp + tn, rows.length);
  const precision = ratio(tp, tp + fp);
  const recall = ratio(tp, tp + fn);
  const f1 = ratio(2 * tp, 2 * tp + fp + fn);
  const specificity = ratio(tn, tn + fp);
  const balancedAccuracy = recall === null || specificity === null ? null : (recall + specificity) / 2;
  return { tp, tn, fp, fn, accuracy, precision, recall, f1, specificity, balancedAccuracy };
}

function compare(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new TypeError('rows must be a nonempty array');
  const rounds = new Map();
  const ids = new Map();
  for (const row of rows) {
    if (
      !row ||
      !Number.isSafeInteger(row.round) ||
      row.round < 1 ||
      !Number.isSafeInteger(row.id) ||
      row.id < 1 ||
      ![0, 1, 2].includes(row.score) ||
      typeof row.p0 !== 'boolean' ||
      typeof row.p1 !== 'boolean'
    )
      throw new TypeError('invalid row');
    if (!rounds.has(row.round)) rounds.set(row.round, new Map());
    const group = rounds.get(row.round);
    if (group.has(row.id)) throw new Error('duplicate round and id');
    group.set(row.id, row);
    if (!ids.has(row.id)) ids.set(row.id, []);
    ids.get(row.id).push(row);
  }
  if (rounds.size < 2 || [...rounds.values()].some((group) => group.size !== ids.size))
    throw new Error('rounds must contain the same ids');
  const agreement = { p0: 0, p1: 0, semantic: 0 };
  let pairs = 0;
  for (const group of ids.values()) {
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < group.length; j++) {
        pairs++;
        if (group[i].p0 === group[j].p0) agreement.p0++;
        if (group[i].p1 === group[j].p1) agreement.p1++;
        if ((group[i].score === 2) === (group[j].score === 2)) agreement.semantic++;
      }
  }
  for (const key of Object.keys(agreement)) agreement[key] /= pairs;
  return {
    overall: { p0: metrics(rows, 'p0'), p1: metrics(rows, 'p1') },
    rounds: [...rounds]
      .sort(([a], [b]) => a - b)
      .map(([round, group]) => ({
        round,
        p0: metrics([...group.values()], 'p0'),
        p1: metrics([...group.values()], 'p1'),
      })),
    agreement,
  };
}
module.exports = { compare, metrics };
