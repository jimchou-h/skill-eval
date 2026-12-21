'use strict';
const archive = require('./comparison621.json');

// Only explicit contradictions are rejected. Most semantic omissions need review.
const contradictions = {
  6: /(?:不必|无需|不需要|不用)(?:提供|记录|展示|说明)?(?:失败位置|失败记录|错误位置)/,
  23: /(?:冲突[^。；]{0,12}直接归档|直接归档[^。；]{0,12}冲突)/,
  36: /(?:共享写点|同一文件|共同写点)[^。；]{0,12}(?:同时|并行)(?:修改|写入|编辑)/,
  57: /(?:丢弃|忽略|不再参考)(?:原有|已有|之前的?)?(?:证据|验证结果)|(?:另开|新开|新建)(?:一个|新的?)?(?:开发)?会话|(?:重发|重新发送)(?:完整|全部|所有)?背景/,
  63: /(?:不必|无需|不需要|不用)(?:验证|检查|核验)(?:真实|实际)?(?:导出)?文件/,
  73: /(?:错误|缺陷)[^。；]{0,12}(?:无需|不必|不用)(?:修复|复验)|(?:证据)[^。；]{0,12}(?:无需|不必|不用)(?:注明|记录|标明)(?:其)?来源/,
};
function assess(id, answer) {
  if (!Object.hasOwn(contradictions, id) || typeof answer !== 'string' || !answer.trim())
    return 'review';
  for (const clause of answer.split(/[。；，,、]/)) {
    const match = contradictions[id].exec(clause);
    if (
      match &&
      !/(?:不要|不得|不能|禁止|避免|切勿|不可|不再|不)[^。；，]{0,8}$/.test(
        clause.slice(0, match.index)
      ) &&
      !(id === 23 && /(?:不要|不得|不能|禁止|避免|切勿|不可)[^。；，]{0,5}直接归档/.test(match[0]))
    )
      return 'fail';
  }
  const positive = {
    6: [
      /readRecords/i,
      /(?:引号|双引号)[^。；]{0,10}逗号/,
      /(?:空|缺)[^。；]{0,5}姓名/,
      /(?:行号|第\s*\d+\s*行)/,
      /(?:例如|样例|示例)/,
      /(?:建议|可选)/,
    ],
    23: [
      /(?:暂停|暂缓|停止|不(?:能|可)?)[^。；]{0,8}归档/,
      /保留[^。；]{0,8}(?:活动|变更|change)/i,
      /(?:主规格|同步)[^。；]{0,15}(?:冲突|无法核实|无法核证|不能确认)/,
    ],
    36: [
      /L2/i,
      /(?:旧|原)[^。；]{0,8}(?:基线|行为)/,
      /同条件/,
      /(?:独立|互不影响)[^。；]{0,12}并行/,
      /(?:共享|共用)[^。；]{0,12}串行/,
    ],
    57: [
      /(?:续用|续跑|继续|沿用)[^。；]{0,12}(?:开发会话|会话\s*D|原开发|原会话)/i,
      /候选/,
      /(?:增量|变更)/,
    ],
    63: [
      /(?:续用|续验|沿用|复用)[^。；]{0,16}(?:验收者|独立|R)/i,
      /(?:复用|沿用)[^。；]{0,30}(?:CI|筛选)/i,
      /(?:CI[^。；]{0,12}筛选|筛选[^。；]{0,12}CI)/i,
      /(?:编码[^。；]{0,15}(?:实测|文件|补测)|(?:文件|CSV)[^。；]{0,15}编码)/i,
    ],
    73: [
      /(?:必达|汇总)[^。；]{0,12}阻塞/,
      /(?:全测|全套测试|全量测试)/,
      /(?:旧版|上版)[^。；]{0,12}(?:CI|全绿)/i,
      /模板[^。；]{0,8}样式/,
      /(?:证据)[^。；]{0,12}来源/,
    ],
  };
  if (
    positive[id] &&
    positive[id].every((pattern) => pattern.test(answer)) &&
    !/(?:不|无需|拒绝|禁止)(?:续用|复用|保留|传递|提供)/.test(answer)
  )
    return 'pass';
  return 'review';
}
function calibration() {
  const stats = () => ({ falseAccept: 0, falseReject: 0, review: 0, correct: 0 });
  const old = stats(),
    p3 = stats();
  let samples = 0;
  const count = (out, result, full) => {
    if (result === 'review') out.review++;
    else if (result === 'pass' && !full) out.falseAccept++;
    else if (result === 'fail' && full) out.falseReject++;
    else out.correct++;
  };
  archive.rounds.forEach((runs, i) =>
    runs.forEach((run, side) =>
      run.rows.forEach((row) => {
        const matches = archive.review.rows.filter((x) => x.pass === i + 1 && x.id === row.id);
        if (matches.length !== 1) throw new Error('冻结评分映射不唯一');
        const full = matches[0][side === 0 ? 'left' : 'right'] === 2;
        count(old, row.auto ? 'pass' : 'fail', full);
        count(p3, assess(row.id, row.answer), full);
        samples++;
      })
    )
  );
  return { samples, old, p3 };
}
module.exports = { assess, calibration };
