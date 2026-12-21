// Offline checks only. Historical traces were produced with the older UW snapshot.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const {tree,hash} = require('../../../../lib/files.cjs')
const root = path.resolve(__dirname,'../../../..')
const name = 'unified-dev-workflow'
const dir = v => path.join(__dirname,v,name)
const original = tree(dir('baseline'))
const candidate = tree(dir('candidate'))
assert.deepEqual(Object.keys(original).sort(),Object.keys(candidate).sort())
assert.deepEqual(Object.keys(original).filter(k => original[k] !== candidate[k]),['SKILL.md'])
const parts = v => fs.readFileSync(path.join(dir(v),'SKILL.md'),'utf8').replaceAll('\r\n','\n').split(/## 3\. L2 \/ L3 按需读取|1\. \*\*规划\*\*/)
const [before,rule,after] = parts('candidate')
assert.equal(parts('candidate').length,3)
assert.equal(before,parts('baseline')[0])
assert.equal(after,parts('baseline')[2])
for(const phrase of ['默认委派','独立验收','共享写点串行','主会话逐项核对 AC','启动者跟到结束','留意超时','及时上报','强制检查','候选变化']) assert(rule.includes(phrase))
const installed = path.join(require('os').homedir(),'.agents/skills',name)
if (fs.existsSync(installed)) console.log('Installed matches baseline:',JSON.stringify(tree(installed))===JSON.stringify(original))
console.log('Unchanged test bank:',require(path.join(dir('candidate'),'test-prompts.json')).length)
if(!process.argv.includes('--history'))process.exit(0)
for(const run of ['2026-12-21T10-34-14-319Z-5T9lmI','2026-12-21T11-09-05-855Z-vj0JRd']){
 const pairs = require(path.join(root,'runs',run,'pairs.json'))
 const rows = pairs.map(({candidate:m})=>{
  const source = path.join(m.dir,'codebuddy-'+m.caseIndex+'.json')
  assert.equal(hash(source),require(path.join(m.dir,'result.json')).sources[m.caseIndex-1].sha256)
  const data = require(source)
  const events=data.events.filter(e=>!e.parent&&e.ok)
  const start=events.findIndex(e=>e.role==='builder')
  const end=events.findIndex(e=>e.role==='reviewer')
  assert(start>=0&&end>start)
  const reads=events.slice(0,start).filter(e=>e.tool==='Read').map(e=>e.file)
  const repeat=events.slice(start+1,end).filter(e=>e.tool==='Read'&&reads.includes(e.file)).length
  return {id:m.id,repeat,mainTest:m.cost.mainRepeat,independent:m.cost.independent,
    editAfterReview:events.slice(end+1).filter(e=>e.tool==='Edit').length}
 })
 console.log(pairs[0].candidate.model,rows)
}
