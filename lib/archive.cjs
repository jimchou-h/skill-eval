'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { read, json, hash, save } = require('./files.cjs');
const { prompts } = require('./cases.cjs');
const { isolatedSkill } = require('./pf-runner.cjs');
const sum = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const file = (dir, key) => path.join(dir, key + '.json');
const get = (dir, key) => json(file(dir, key));
const levels = ['fail', 'partial', 'pass'];
const roots = () => path.resolve(process.env.SKILL_EVAL_SUITES || path.join(__dirname, '../suites'));
const label = name => name === 'unified-dev-workflow' ? 'uw' : name;

// Untrusted names and versions must never become arbitrary filesystem paths.
function checked(name) {
  assert(/^[a-z0-9][a-z0-9_-]{0,127}$/.test(name) && !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(name), '技能名称无效');
  return name;
}
function directory(...parts) {
  let dir = roots();
  for (const part of parts) {
    assert(typeof part === 'string' && /^[\w-]+$/.test(part));
    dir = path.join(dir, part);
    const info = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (info) assert(info.isDirectory(), '归档路径含链接或非目录');
  }
  return dir;
}
function identify(skill) {
  const { name, root, files } = isolatedSkill(skill);
  const doc = read(path.join(root, 'SKILL.md'));
  const header = require('js-yaml').load(doc.split(/^---[ \t]*\r?$/m)[1]);
  const v = header.version ?? header.metadata?.version ??
    doc.match(/^# [^\r\n]*?\b(V\d+(?:\.\d+){1,3})\b/im)?.[1];
  const digest = sum(files.sort().map(f => [f.replaceAll('\\','/'), hash(path.join(root, f))]));
  const version = v != null && /^[\w.+-]{1,80}$/.test(String(v)) ? String(v) : 'sha256-' + digest;
  return { skill: checked(label(name)), name, version, digest };
}
function context(dir) {
  const result = get(dir, 'result');
  if (!result.archiveContext) return null;
  assert.equal(hash(file(dir, 'archive-context')), result.archiveContext, '归档来源已改变');
  return get(dir, 'archive-context');
}
function prepare(cmd, args, explicit) {
  const pf = cmd === 'pf';
  const [op, source, , target] = pf ? args : [cmd, ...args];
  if (pf && op === 'study') return {op,rounds:args.map(dir=>context(dir))};
  if (pf && op === 'compare' && source) return {op,source,rounds:context(source)?.rounds};
  if (!(pf ? ['live','team','import','rescore','plan','pair','grade'] : ['eval','pair','grade']).includes(op)) return;
  if (!source) return;
  const prior = ['import','rescore','grade'].includes(op) ? source : pf && op === 'pair' ? target : null;
  const inherited = prior && fs.existsSync(file(prior, 'result')) ? context(prior) : null;
  const live = pf && ['live','team'].includes(op);
  let skill = live ? (target === '-' ? null : target) : explicit;
  if (!skill && !prior && !live && fs.existsSync(source)) {
    const parent = path.dirname(path.resolve(source));
    if (fs.existsSync(path.join(parent, 'SKILL.md'))) skill = parent;
  }
  const info = skill ? identify(skill) : inherited?.info;
  if (explicit && inherited?.info?.name) assert.deepEqual(info,inherited.info,'指定技能与原评测身份不符');
  const bankFile = skill && path.join(skill,'test-prompts.json');
  let bank = inherited?.bank;
  if (!inherited?.info?.name && bankFile && fs.lstatSync(bankFile,{throwIfNoEntry:false})?.isFile()) {
    bank = json(bankFile);
    prompts(bank);
  }
  if (!bank && op === 'team') {
    bank = json(source).map(({id,prompt,level,checks})=>({id,prompt,level,checks}));
    prompts(bank);
  }
  if (!bank && !prior && op !== 'team' && fs.statSync(source,{throwIfNoEntry:false})?.isFile()) bank = json(source);
  return { op, pf, source, info, bank, inherited, skill };
}
function selected(pre, out) {
  const { op, source, pf, inherited } = pre;
  if (op === 'grade') {
    if (inherited) return inherited.cases;
    const key = get(source,'key');
    return get(source,'blind').map(({prompt,fixture,expected},i) =>
      ({id:key[i].id,prompt,...(fixture ? {fixture} : {}),expected}));
  }
  if (op === 'pair' && pf && inherited) return inherited.cases;
  if (!pf) return json(source);
  return get(['plan','live','team'].includes(op) ? out : source,'cases');
}
function buildRows(pre, out, args) {
  const { op, source } = pre;
  if (op === 'grade') {
    const key = get(source,'key'), blind = get(source,'blind');
    const metrics = pre.pf ? get(source,'metrics') : [];
    return get(out,'grades').map((g,i) => ({
      id:g.id, grade:levels[g.right], reason:g.why, left:g.left, right:g.right,
      answer:blind[i][key[i].first ? '甲' : '乙'], baselineAnswer:blind[i][key[i].first ? '乙' : '甲'],
      ...usage(metrics[i] || {})
    }));
  }
  if (op === 'eval') {
    const answers = new Map(json(args[1]).map(a => [String(a.id),a.answer]));
    return get(out,'assertions').map(x => ({
      id:x.id, answer:answers.get(String(x.id)), grade:x.passed?'pass':'fail', failed:x.failed
    }));
  }
  return get(out,'metrics').map(m => ({
    id:m.id, answer:m.answer, grade:m.auto === true?'pass':m.auto === false?'fail':'unchecked',
    ...usage(m)
  }));
}
function usage(m) {
  return Object.fromEntries(['input','cached','output','ms','estimatedCost'].map(k=>[k,m[k]??null]));
}
function finish(pre, out, result, args) {
  if (pre?.op === 'study') {
    save(out,'archive-context.json',{rounds:pre.rounds});
    result.archiveContext = hash(file(out,'archive-context'));
    return;
  }
  if (pre?.op === 'compare') {
    if (!pre.rounds) return; // Frozen legacy studies have no per-round skill identity.
    const grades = get(out,'rows'), blind = get(pre.source,'blind');
    result.archives = [];
    for (const [i,ctx] of pre.rounds.entries()) {
      if (!ctx) continue;
      const rows = grades.filter(g=>g.round===i+1).map(g=>({
        id:g.id, grade:levels[g.score], reason:g.tie || [g.why1,g.why2].join(' / '),
        answer:blind[g.n-1].answer, ms:g.ms
      }));
      result.archives.push(publish(out,ctx,rows,'semantic','compare',null,'-round-'+(i+1)));
    }
    return;
  }
  if (!pre || (pre.op === 'grade' && !fs.existsSync(file(out,'grades')))) return;
  const cases = selected(pre,out);
  if (pre.pf && ['live','import','rescore','plan'].includes(pre.op)) {
    const planDir = ['import','rescore'].includes(pre.op) ? pre.source : out;
    const tests = get(planDir,'config').tests;
    // Built-in suites can change their assertions without changing the prompt.
    for (const [i,c] of cases.entries()) {
      if (!c.checks && tests[i]?.assert?.length) c.assertions = tests[i].assert;
    }
  }
  if (pre.op === 'team') {
    const tasks = new Map(pre.bank.map(t=>[String(t.id),t]));
    for (const c of cases) {
      const task = tasks.get(String(c.id));
      if (task) Object.assign(c,{level:task.level,checks:task.checks});
    }
  }
  if (pre.op === 'eval' || (pre.op === 'pair' && !pre.pf)) {
    assert.equal(hash(pre.source),result.casesHash ?? result.sourceHashes[0]);
    if (pre.op === 'eval') assert.equal(hash(args[1]),result.answersHash);
  }
  prompts(cases);
  const bank = pre.bank ?? cases;
  if (pre.skill && fs.existsSync(path.join(pre.skill,'test-prompts.json'))) {
    const source = path.join(pre.skill,'test-prompts.json');
    assert(fs.lstatSync(source).isFile(),'题库必须为普通文件');
    assert.deepEqual(json(source),bank,'评测期间题库发生变化');
  }
  const digest = sum(bank);
  const info = pre.info ?? { skill:'dataset-'+digest.slice(0,20), version:'sha256-'+digest, digest };
  if (pre.skill) assert.deepEqual(identify(pre.skill),info,'评测期间技能内容发生变化');
  const configDir = ['import','rescore'].includes(pre.op) ? pre.source : out;
  const model = pre.pf && pre.op !== 'pair' && pre.op !== 'grade'
    ? get(configDir,'config').providers[0].id : pre.inherited?.model ?? null;
  const ctx = {info,bank,cases,model};
  if (pre.op !== 'grade') {
    save(out,'archive-context.json',ctx);
    result.archiveContext = hash(file(out,'archive-context'));
  }
  if (['plan','pair'].includes(pre.op)) return;
  const rows = buildRows(pre,out,args);
  const method = pre.op === 'grade'?'semantic':'auto';
  result.archive = publish(out,ctx,rows,method,pre.op);
}

function record(skill, id) {
  const dir = directory(checked(skill),'regression','history',id);
  const meta = get(dir,'manifest');
  assert.equal(meta.skill,skill);
  assert.equal(meta.id,id);
  for (const name of ['bank','cases','review','comparison']) {
    assert.equal(hash(file(dir,name)),meta.hashes[name], '归档文件有变动 '+name);
  }
  return {meta, bank:get(dir,'bank'), cases:get(dir,'cases'), rows:get(dir,'review').rows};
}
function legacy(skill) {
  const root = directory(skill,'regression');
  if (skill !== 'uw' || !fs.existsSync(file(root,'index'))) return;
  const index = require('../suites/uw/regression/check.cjs').verify(root);
  const version = index.baseline, dir = path.join(root,version);
  return {meta:{id:version,version,method:'semantic'},bank:get(dir,'test-prompts'),
    cases:get(dir,'cases'),rows:get(dir,'review').rows,versions:index.versions};
}
function baseline(skill, method) {
  const root = directory(skill,'regression','history');
  const pointer = 'baseline-'+method;
  if (fs.existsSync(file(root,pointer))) {
    const id = get(root,pointer).id;
    const old = method === 'semantic' && skill === 'uw' && /^V/.test(id) ? legacy(skill) : null;
    const b = old?.meta.id === id ? old : record(skill,id);
    assert.equal(b.meta.method,method);
    return b;
  }
  return method === 'semantic' ? legacy(skill) : undefined;
}
function compare(base, current) {
  if (!base) return {baseline:null};
  const result = {baseline:base.meta.id};
  for (const key of ['bank','cases']) {
    const old = new Map(base[key].map(x=>[String(x.id),x]));
    const diff = {added:[],removed:[],changed:[]};
    const same = [];
    for (const item of current[key]) {
      const id = String(item.id), prior = old.get(id);
      if (!prior) diff.added.push(id);
      else if (!isDeepStrictEqual({...item,id},{...prior,id})) diff.changed.push(id);
      else same.push(id);
      old.delete(id);
    }
    diff.removed = [...old.keys()];
    result[key] = diff;
    if (key === 'bank') continue;
    const scores = rows => new Map(rows.map(r=>[String(r.id),levels.indexOf(r.grade)]));
    const a = scores(base.rows), b = scores(current.rows);
    const changes = {improved:[],regressed:[],unchanged:[],unchecked:[]};
    for (const id of same) {
      const x = a.get(id), y = b.get(id);
      changes[x<0||y<0?'unchecked':x===y?'unchanged':y>x?'improved':'regressed'].push(id);
    }
    result.scores = changes;
  }
  return result;
}
function publish(out, ctx, rows, method, op, parent, suffix = '') {
  const {info,bank,cases,model} = ctx;
  const skill = checked(info.skill), id = path.basename(out) + suffix;
  const history = directory(skill,'regression','history');
  const dest = directory(skill,'regression','history',id);
  prompts(bank);
  prompts(cases);
  const ids = new Set(cases.map(c=>String(c.id)));
  const counts = {pass:0,partial:0,fail:0,unchecked:0};
  for (const row of rows) {
    assert(ids.delete(String(row.id)) && Object.hasOwn(counts,row.grade), '题号或成绩不匹配');
    counts[row.grade]++;
  }
  assert(!ids.size && rows.length,'缺少评测记录');
  const base = baseline(skill,method) ?? (counts.unchecked === rows.length ? baseline(skill,'semantic') : null);
  const comparison = compare(base,{bank,cases,rows});
  if (base && base.meta.method !== method) comparison.referenceOnly = true;
  const root = roots();
  fs.mkdirSync(history,{recursive:true,mode:0o700});
  const tmp = fs.mkdtempSync(path.join(history,'.pending-'));
  const hashes = {};
  for (const [name,value] of Object.entries({bank,cases,review:{rows},comparison})) {
    save(tmp,name+'.json',value);
    hashes[name] = hash(file(tmp,name));
  }
  const meta = {...info,id,method,op,model,parent,counts,hashes};
  save(tmp,'manifest.json',meta);
  fs.renameSync(tmp,dest);
  if (!base && !counts.unchecked) {
    try { save(history,'baseline-'+method+'.json',{id}); }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  return {skill,version:info.version,id,counts,method,baseline:baseline(skill,method)?.meta.id??null,
    path:path.relative(root,dest).split(path.sep).join('/')};
}

function command([op,name,id,scores,...rest],out) {
  const skill = checked(label(name || ''));
  const root = directory(skill,'regression','history');
  if (op === 'list' && !id) {
    const ids = fs.existsSync(root) ? fs.readdirSync(root,{withFileTypes:true})
      .filter(x=>x.isDirectory()&&!x.name.startsWith('.')).map(x=>x.name).sort() : [];
    const old = legacy(skill);
    return {skill,legacy:old && Object.fromEntries(Object.entries(old.versions).map(([v,e])=>[v,{count:e.count,results:e.results}])),
      baselines:{auto:baseline(skill,'auto')?.meta.id,semantic:baseline(skill,'semantic')?.meta.id},
      runs:ids.map(run=>{const {hashes,...meta}=record(skill,run).meta;return meta;})};
  }
  assert(id && !rest.length,'archive list|review|promote');
  const frozen = op === 'promote' && skill === 'uw' && /^V/.test(id) ? legacy(skill) : null;
  const entry = frozen?.meta.id === id ? frozen : record(skill,id);
  const {meta,bank,cases,rows} = entry;
  if (op === 'promote' && !scores) {
    assert(!meta.counts?.unchecked,'待评分的记录不能设为基线');
    const previous = baseline(skill,meta.method)?.meta.id;
    const tmp = 'next-'+crypto.randomUUID();
    save(root,tmp+'.json',{id});
    fs.renameSync(file(root,tmp),file(root,'baseline-'+meta.method));
    return {skill,method:meta.method,previous,baseline:id};
  }
  assert(op==='review' && scores,'archive review <skill> <run-id> <scores.json>');
  const input = json(scores);
  const marks = new Map(input.map(x=>[String(x.id),x]));
  assert(marks.size===input.length && marks.size===rows.length,'评分数量不符');
  const graded = rows.map(row=>{
    const mark=marks.get(String(row.id));
    assert(mark && levels.includes(mark.grade) && typeof mark.reason==='string' && mark.reason.trim(),'缺少有效评分 '+row.id);
    return {...row,grade:mark.grade,reason:mark.reason};
  });
  const {version,digest,model} = meta;
  return {archive:publish(out,{info:{skill,version,digest,name:meta.name},bank,cases,model},graded,'semantic','review',id)};
}

// Planning never submits prompts or creates a model run.
function propose(dir, count = '15') {
  assert(/^[1-9]\d*$/.test(count) && Number.isSafeInteger(Number(count)), '题数须为正整数');
  const info = identify(dir);
  const { skill, version } = info;
  const target = file(dir, 'test-prompts');
  const ref = baseline(skill,'semantic') ?? baseline(skill,'auto');
  const summary = { ...info, baseline:ref?.meta.id ?? null, requiresConfirmation:true };
  const stat = fs.lstatSync(target,{throwIfNoEntry:false});
  if (!stat) return {...summary, total:0, ids:[], estimatedCalls:0, needsCases:true};
  assert(stat.isFile(),'题库必须为普通文件');
  const bank = json(target);
  prompts(bank);
  const ids = bank.map(q=>String(q.id));
  const present = new Set(ids);
  const history = directory(skill,'regression','history');
  const runs = fs.existsSync(history) ? fs.readdirSync(history,{withFileTypes:true})
    .filter(e=>e.isDirectory()&&!e.name.startsWith('.')).map(e=>e.name).sort().reverse() : [];
  let last, previous;
  for (const id of runs) {
    const run = record(skill,id);
    if (!last && !run.meta.counts.unchecked) last = run;
    if (!previous && run.meta.version !== version) previous = run.bank;
    if (last && previous) break;
  }
  const old = legacy(skill);
  if (!previous && old) {
    const versions = Object.keys(old.versions);
    const i = versions.indexOf(version);
    const prior = i === -1 ? old.meta.version : versions[i-1];
    if (prior) previous = get(path.join(directory(skill,'regression'),prior),'test-prompts');
  }
  last ??= ref;
  const oldIds = new Set(previous?.map(q=>String(q.id)));
  const added = previous ? ids.filter(id=>!oldIds.has(id)) : [];
  const retry = ['fail','partial'].flatMap(grade=>(last?.rows ?? [])
    .filter(r=>r.grade===grade && present.has(String(r.id))).map(r=>String(r.id)));
  const core = ref?.cases.map(q=>String(q.id)).filter(id=>present.has(id)) ?? [];
  const selected = [...new Set([...retry,...added,...core,...ids])].slice(0,Number(count));
  return {...summary, total:bank.length, bankHash:hash(target), lastRun:last?.meta.id ?? null,
    retry, added, ids:selected, provider:'Codex', estimatedCalls:selected.length};
}
module.exports = {prepare,finish,command,compare,propose};
