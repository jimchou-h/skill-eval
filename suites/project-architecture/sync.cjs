'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { prompts } = require('../../lib/cases.cjs');

// 只有公开的三模式题从 DevKit 同步。历史题、源码和盲评答卷不在这条路径上。
function groupCases(rows) {
  prompts(rows);
  const groups = { review: [], record: [], revisit: [] };
  for (const {id, prompt, expected} of rows) {
    assert(/^[1-9]\d*$/.test(String(id)) && typeof expected === 'string' && expected.trim(), '题号或判据无效');
    const mode = String(id) === '1' ? 'review' : /^(review|record|revisit)\s/i.exec(prompt)?.[1].toLowerCase();
    assert(mode && !(String(id) === '1' && /^(record|revisit)\s/i.test(prompt)), '请核对题目模式 ' + id);
    // 只拦常见泄露标志，仍须人工审核同步差异。
    for (const value of [prompt, expected]) {
      assert(!/[\r\n]|[a-z]:[\\/]|\/(?:Users|home|mnt)\/|diff --git|@@ -\d|https?:\/\/|[\w.-]+@[\w.-]+\.|(?:api[_-]?key|token|password)\s*[:=]|sk-[\w-]{12,}|-----BEGIN|(?:import|export|function)\s+\w+/i.test(value),
        '发现潜在私有内容，请先审查题号 ' + id);
    }
    groups[mode].push({ id: String(id), prompt, expected });
  }
  for (const cases of Object.values(groups)) assert(cases.length, '禁止同步空模式');
  return groups;
}

if (require.main === module) {
  const [action, root, ...rest] = process.argv.slice(2);
  assert(['check', 'sync'].includes(action) && !rest.length, '用法：node sync.cjs check|sync [agent-devkit 根目录]');
  const source = root || process.env.AGENT_DEVKIT_HOME || path.resolve(__dirname, '../../../agent-devkit');
  const file = path.join(source, 'skills/project-architecture/test-prompts.json');
  const groups = groupCases(JSON.parse(fs.readFileSync(file, 'utf8')));
  for (const [mode, cases] of Object.entries(groups)) {
    const out = path.join(__dirname, mode, 'cases.json');
    const data = JSON.stringify(cases, null, 2) + '\n';
    if (action === 'sync') {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, data);
    } else {
      assert(fs.readFileSync(out,'utf8').replaceAll('\r\n','\n') === data, mode + ' 与 DevKit 不一致');
    }
    console.log(action, mode, cases.length);
  }
}
module.exports = { groupCases };
