'use strict';

function gate(input) {
  const fail = () => {
    throw new TypeError('门禁输入不足或无效');
  };
  if (
    !input ||
    typeof input !== 'object' ||
    !Array.isArray(input.groups) ||
    !input.groups.length ||
    !Array.isArray(input.labs) ||
    input.labs.length !== 2
  )
    fail();
  const reasons = [];
  const add = (level, message) => reasons.push({ level, message });
  const names = new Set();
  for (const group of input.groups) {
    if (
      !group ||
      typeof group.name !== 'string' ||
      !group.name.trim() ||
      names.has(group.name) ||
      !Array.isArray(group.rows) ||
      !group.rows.length
    )
      fail();
    names.add(group.name);
    let left = 0,
      right = 0,
      fullLeft = 0,
      fullRight = 0;
    const seen = new Set();
    for (const row of group.rows) {
      if (
        !row ||
        !(
          (typeof row.id === 'string' && row.id.trim()) ||
          (Number.isSafeInteger(row.id) && row.id >= 0)
        ) ||
        !Number.isSafeInteger(row.pass) ||
        row.pass < 0 ||
        ![0, 1, 2].includes(row.left) ||
        ![0, 1, 2].includes(row.right)
      )
        fail();
      const key = JSON.stringify([row.id, row.pass]);
      if (seen.has(key)) fail();
      seen.add(key);
      left += row.left;
      right += row.right;
      fullLeft += Number(row.left === 2);
      fullRight += Number(row.right === 2);
      if (row.right === 0 && row.left > 0) add('BLOCK', `${group.name} 的 ${row.id} 新增零分`);
      else if (row.right < row.left) add('REVIEW', `${group.name} 的 ${row.id} 单题下降`);
    }
    if (right < left) add('BLOCK', `${group.name} 总分下降`);
    if (fullRight < fullLeft) add('BLOCK', `${group.name} 完整数下降`);
  }
  for (const [index, lab] of input.labs.entries()) {
    if (
      !lab ||
      typeof lab !== 'object' ||
      !Number.isSafeInteger(lab.duplicate) ||
      lab.duplicate < 0 ||
      !Array.isArray(lab.gaps)
    )
      fail();
    for (const key of ['public', 'hidden', 'redGreen', 'syntax']) {
      if (typeof lab[key] !== 'string' || !/^\d+\/\d+$/.test(lab[key])) fail();
      const [passed, total] = lab[key].split('/').map(Number);
      if (!Number.isSafeInteger(passed) || !Number.isSafeInteger(total) || total <= 0 || passed > total)
        fail();
      if (passed !== total) add('BLOCK', `${index ? '新' : '旧'}版本实作 ${key} 不完整`);
    }
    if (lab.gaps.length) add('BLOCK', `${index ? '新' : '旧'}版本实作证据不完整`);
  }
  if (input.labs[1].duplicate > input.labs[0].duplicate) add('REVIEW', '同条件重测增加');
  if (input.live !== undefined) {
    const live = input.live;
    if (
      !live ||
      typeof live.pending !== 'boolean' ||
      !Number.isSafeInteger(live.conflicts) ||
      live.conflicts < 0 ||
      !Number.isSafeInteger(live.errors) ||
      live.errors < 0
    )
      fail();
    if (live.pending) add('REVIEW', '现场结果待评');
    if (live.conflicts) add('REVIEW', '现场自动评分存在分歧');
    if (live.errors) add('REVIEW', '现场结果存在错误');
  }
  return {
    status: reasons.some((r) => r.level === 'BLOCK') ? 'BLOCK' : reasons.length ? 'REVIEW' : 'PASS',
    reasons,
  };
}
module.exports = { gate };
