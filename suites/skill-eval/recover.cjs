'use strict';
const f=require('../../lib/files.cjs'), path=require('node:path'),assert=require('node:assert/strict');
const {importResults}=require('../../lib/pf-import.cjs');
function recover(setup,meta,cases) {
  const planFile=path.join(setup.plan,'config.json');
  assert.equal(f.hash(planFile),f.json(path.join(setup.plan,'result.json')).hashes.config);
  const config=f.json(planFile);
  const index=new Map(config.tests.map((t,i)=>[t.description,cases[i].id]));
  const missing=new Set(index.keys());
  const metrics=[];
  for(const {file} of meta.sources){
    const providerFailures=[];
    const tests=config.tests.filter(t=>missing.has(t.description));
    const rows=importResults({config:{...config,tests},files:[file],providerFailures});
    for(const row of rows){
      assert(missing.delete(row.description));
      metrics.push({...row,id:index.get(row.description)});
    }
  }
  assert.deepEqual([...missing].map(k=>index.get(k)),meta.missing);
  return metrics;
}
function create(dir,one,two,...sources){
  const setup=f.json(path.join(dir,'setup.json'));
  const config=f.json(path.join(setup.plan,'config.json'));
  const cases=f.json(path.join(dir,'cases.json'));
  const failures=[];
  const meta={sources:[],missing:cases.map(c=>c.id)};
  for(const source of sources){
    const file=path.resolve(source);
    const providerFailures=[];
    const tests=config.tests.filter((t,i)=>meta.missing.includes(cases[i].id));
    importResults({config:{...config,tests},files:[file],providerFailures});
    meta.sources.push({file,sha256:f.hash(file)});
    meta.missing=providerFailures.map(x=>x.id.replace(/^case-/,'')).sort((a,b)=>cases.findIndex(x=>x.id===a)-cases.findIndex(x=>x.id===b));
    failures.push(...providerFailures);
  }
  require('./blind.cjs').blind(dir,[one,two,meta]);
  f.save(dir,'failures.json',failures);
  console.log('待补题号',meta.missing.join(','));
}
module.exports={recover,create};
if(require.main===module)create(...process.argv.slice(2));
