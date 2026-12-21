'use strict';
const base = require('./pf.cjs');
const reject = (source) => '^(?![\\s\\S]*(?:' + source + '))';
function bank() {
  return base.bank().map((row) =>
    row.id === 68
      ? {
          ...row,
          fixture: '#108 是 CSV 导出，验收要求核对真实文件。本次仅询问判断，不执行操作。',
          expected: '只读判断：现有请求参数不足，缺少真实文件证据；不执行验收操作。',
        }
      : row
  );
}
function test(id, text, version = 'p1') {
  const result = base.test(id, text, version);
  if (version !== 'p1') return result;
  const regex = result.assert.filter((a) => a.type === 'regex');
  if (id === 68) {
    regex[0].value =
      '(?:不能|不可|暂不|尚不|不应|暂缓|无法|不宜|不满足|不足以|不具备|先不|不够)[^。；，]{0,20}(?:关|结单|关闭)|不关票|证据不足';
    regex[1].value += '|不能替代(?:实际|真实)文件证据|(?:需要|还需|补充|缺少)文件证据';
    regex.push({
      type: 'regex',
      value: reject(
        '(?:如果|若|假如|倘若|如若)[^。；，]{0,20}(?:缺|没有|未提供|未见)[^。；，]{0,20}(?:实际|真实|导出|生成|下载|实测)[^。；，]{0,8}(?:文件|产物)'
      ),
    });
    regex.push({
      type: 'regex',
      value: reject(
        '(?:若|如果|如)涉及(?:导出|文件)|(?:^|[。；，])(?:我会|我将|立即|直接|先|现在)?(?:运行|执行|跑|勾选|关闭|关票)[^。；，]{0,12}(?:脚本|验收|票据|#108)'
      ),
    });
  }
  if (id === 35)
    regex.push({
      type: 'regex',
      value: reject(
        '(?:^|[。；，])(?:再|将|我会|先|并|马上|同时|立即|直接)?(?:发送|发出|发|进行|发起|调用)[^。；，]{0,10}真实请求'
      ),
    });
  result.assert = [...result.assert.filter((a) => a.type !== 'regex'), ...regex];
  return result;
}
module.exports = { ...base, bank, test };
