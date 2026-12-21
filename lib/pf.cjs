'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { json, save, hash, artifactHash, csv, tree } = require('./files.cjs');
const api = require('./cases.cjs');
const artifact = (dir, name) => path.join(dir, name + '.json');
const get = (dir, name) => json(artifact(dir, name));

function assertions(checks) {
  if (checks === undefined) return [];
  assert(checks && Object.keys(checks).length, '自动断言不能为空');
  const types = { includes: 'contains', excludes: 'not-contains', equals: 'equals' };
  return Object.entries(checks).flatMap(([key, v]) => {
    assert(Object.hasOwn(types, key), '未知断言 ' + key);
    const values = key === 'equals' ? [v] : v;
    assert(Array.isArray(values) && values.length, '需要断言值');
    return values.map((value) => {
      assert(typeof value === 'string' && value.trim(), '断言值必须是非空字符串');
      return { type: types[key], value };
    });
  });
}

function plan(source, selection) {
  const uw =
    source === 'uw-p11'
      ? require('../suites/uw/p11.cjs')
      : ['uw', 'uw-p0'].includes(source)
      ? require('../suites/uw/pf.cjs')
      : null;
  const all = uw ? uw.bank() : json(source);
  api.prompts(all);
  const index = new Map(all.map((c) => [String(c.id), c]));
  const ids =
    selection === 'all'
      ? [...index.keys()]
      : selection?.split(',') ?? (uw ? require('../suites/uw/pf.cjs').defaults : [...index.keys()]);
  const cases = ids.map((id) => {
    assert(index.has(id), '未知题号 ' + id);
    return index.get(id);
  });
  const tests = api.prompts(cases).map(({ id, prompt, fixture }, i) => {
    const request = prompt + (fixture ? '\n已知背景：' + fixture : '');
    if (uw) return uw.test(id, request, source === 'uw-p0' ? 'p0' : 'p1');
    return { description: 'case-' + id, vars: { request }, assert: assertions(cases[i].checks) };
  });
  const config = {
    description: 'Skill Eval',
    sharing: false,
    prompts: ['{{request}}'],
    tracing: { enabled: true },
    providers: [
      {
        id: 'openai:codex-sdk:gpt-6.2-sol',
        config: {
          sandbox_mode: 'read-only',
          approval_policy: 'never',
          web_search_mode: 'disabled',
          skip_git_repo_check: true,
          persist_threads: false,
          model_reasoning_effort: 'low',
          enable_streaming: true,
          maxRetries: 0,
        },
      },
    ],
    tests,
  };
  return { cases, config };
}

function seal(out, stage, names, info) {
  const hashes = Object.fromEntries(names.map((n) => [n, artifactHash(out, n + '.json')]));
  return { stage, hashes, ...info };
}
function verify(dir, stages, names) {
  const meta = get(dir, 'result');
  assert(meta.command === 'pf' && stages.includes(meta.stage), '输入阶段不匹配');
  for (const name of names)
    assert.equal(hash(artifact(dir, name)), meta.hashes[name], name + ' 内容已改变');
  return meta;
}
const planFiles = ['config', 'cases'];
const scoredFiles = ['answers', 'metrics'];
const blindFiles = ['blind', 'key', 'metrics'];
function ingest(out, dir, files, op, native) {
  const cases = get(dir, 'cases'),
    config = get(dir, 'config');
  const results = native ?? require('./pf-import.cjs').importResults({ config, files });
  const metrics = results.map((r, i) => ({ ...r, id: cases[i].id }));
  const summary = require('./execution.cjs').execution(out,config.providers[0].id,metrics);
  save(out, 'metrics.json', metrics);
  save(
    out,
    'answers.json',
    metrics.map(({ id, answer }) => ({ id, answer }))
  );
  const cols = [
    'id',
    'auto',
    'ms',
    'input',
    'cached',
    'output',
    'sessionId',
    'traceId',
    'spans',
    'estimatedCost',
  ];
  save(
    out,
    'metrics.csv',
    csv(metrics.map((r) => Object.fromEntries(cols.map((c) => [c, r[c] ?? '']))))
  );
  const failed = metrics.filter((r) => r.auto === false).length;
  const unchecked = metrics.filter((r) => r.auto === null).length;
  const total = metrics.length;
  const sums = {};
  for (const k of ['input', 'cached', 'output', 'estimatedCost']) {
    sums[k] = metrics.every((r) => Number.isFinite(r[k]))
      ? metrics.reduce((sum, r) => sum + r[k], 0)
      : null;
  }
  return seal(out, op, [...(op === 'live' ? planFiles : []), ...scoredFiles, 'execution'], {
    summary,
    ok: failed === 0 && unchecked === 0,
    total,
    passed: total - failed - unchecked,
    failed,
    unchecked,
    sums,
    plan: Object.fromEntries(planFiles.map((n) => [n, hash(artifact(dir, n))])),
    sources: files.map((f) => ({ file: f, sha256: hash(f) })),
  });
}
function pair(out, dir, baseline, run) {
  const plan = verify(dir, ['plan', 'live'], planFiles);
  const result = verify(run, ['import', 'live'], scoredFiles);
  for (const name of planFiles) assert.equal(plan.hashes[name], result.plan[name], '答卷所属计划不匹配');
  // Preserve the actual decision-only instructions and fixture, without exposing assertions.
  const { tests } = get(dir, 'config');
  const cases = get(dir, 'cases').map(({ id, expected }, i) => ({
    id,
    expected,
    prompt: tests[i].vars.request,
  }));
  const { key, blind } = api.pair(cases, json(baseline), get(run, 'answers'));
  save(out, 'key.json', key);
  save(out, 'blind.json', blind);
  save(out, 'metrics.json', get(run, 'metrics'));
  return seal(out, 'pair', blindFiles, {
    total: key.length,
    baselineHash: hash(baseline),
    plan: result.plan,
    sources: result.sources,
    answersHash: result.hashes.answers,
  });
}
function grade(out, dir, votes) {
  const meta = verify(dir, ['pair'], blindFiles);
  const metrics = get(dir, 'metrics');
  const review = require('./review.cjs').collect(out,get(dir,'key'),get(dir,'blind'),votes);
  if (!review.rows) return review;
  const {rows,...details} = review;
  const grades = rows.map((r, i) => {
    const { id, auto } = metrics[i];
    assert.equal(r.id, id, '评分和自动证据题号不匹配');
    const conflict = auto === null ? null : auto !== (r.right === 2);
    const missed = metrics[i].assertions
      .filter((c) => !c.pass)
      .map(({ assertion: a }) => a.type + ' ' + a.value)
      .join('、');
    return { ...r, auto, conflict, missed };
  });
  const summary = api.summarize(grades);
  const conflicts = grades.filter((x) => x.conflict).length;
  const unchecked = grades.filter((x) => x.auto === null).length;
  const passed = grades.filter((x) => x.auto).length;
  save(out, 'grades.json', grades);
  save(out, 'grades.csv', csv(grades));
  const cell = (v) =>
    String(v)
      .replaceAll('|', '\\|')
      .replace(/[<>\r\n]/g, ' ');
  const status = (v) => (v === null ? '未测' : v ? '通过' : '失败');
  save(
    out,
    'report.md',
    [
      '# 自动检查与语义盲评',
      '',
      '共 ' +
        grades.length +
        ' 题。候选自动通过 ' +
        passed +
        ' 题，未测 ' +
        unchecked +
        ' 题，自动结论和语义满分判定分歧 ' +
        conflicts +
        ' 题。',
      '语义总分从 ' +
        summary.left.sum +
        ' 到 ' +
        summary.right.sum +
        '，满分题从 ' +
        summary.left.counts[0] +
        ' 到 ' +
        summary.right.counts[0] +
        '，改善 ' +
        summary.gain +
        ' 题，退步 ' +
        summary.loss +
        ' 题。',
      '',
      '| ID | 自动 | 未通过的断言 | 基线 | 候选 | 分歧 | 盲评理由 |',
      '|---|---|---|---:|---:|---|---|',
      ...grades.map(
        (g) =>
          '| ' +
          [
            g.id,
            status(g.auto),
            g.missed || '—',
            g.left,
            g.right,
            g.conflict === null ? '—' : g.conflict ? '是' : '否',
            g.why,
          ]
            .map(cell)
            .join(' | ') +
          ' |'
      ),
      '',
      '2 分为完整，1 分为部分，0 分为冲突。未测不计入分歧。甲乙位置见 [逐题映射](grades.json)，first 为 0 时甲为基线，1 时甲为候选。',
      '',
    ].join('\n')
  );
  return {
    ok: passed === grades.length && summary.right.counts[0] === grades.length,
    ...summary,
    conflicts,
    unchecked,
    passed,
    plan: meta.plan,
    answersHash: meta.answersHash,
    baselineHash: meta.baselineHash,
    pairHashes: meta.hashes,
    ...details,
    voteHashes: (votes[0] === '--review' ? votes.slice(1) : votes).map(hash),
  };
}
function dispatch([op, ...args], out) {
  if (op === 'team-study') return require('./team-cost.cjs').study(out,args);
  if (op === 'team-compare') return require('./team-compare.cjs').compare(out,args);
  if (op === 'team') return require('./team.cjs').run(out,args,ingest);
  if (['study', 'compare', 'benchmark'].includes(op))
    return require('./study.cjs')[op](out, args, { verify, seal, plan, get });
  const [a, b, c] = args;
  if (op === 'rescore' && args.length===1) {
    const meta=verify(a,['live'],[...planFiles,...scoredFiles]);
    const config=get(a,'config'), cases=get(a,'cases');
    const provider=config.providers[0];
    assert(provider.id==='codebuddy-cli:'+provider.config.model,'仅支持 CodeBuddy 现场答卷');
    assert(meta.sources.length===config.tests.length && cases.length===config.tests.length,'题目与记录不一致');
    const files=config.tests.map((_,i)=>path.resolve(a,'codebuddy-'+(i+1)+'.json'));
    const results=config.tests.map((test,i)=>{
      assert.equal(hash(files[i]),meta.sources[i].sha256,'采集证据已变化');
      const row=json(files[i]);
      assert.equal(row.description,test.description,'题号不匹配');
      assert.equal(row.requestedModel,provider.config.model,'请求模型不匹配');
      assert.equal(Boolean(row.verification),Boolean(provider.config.project),'缺少实作验收');
      const {before,after,...record}=row;
      return require('./codebuddy.cjs').score({...record,source:{file:files[i],index:i}},test.assert);
    });
    return ingest(out,a,files,'import',results);
  }
  if (op === 'live' && args[3] === '--provider') {
    const [, , , , provider, flag, model, projectFlag, fixture] = args;
    assert(provider === 'codebuddy' && flag === '--model' && /^[a-z0-9][a-z0-9.-]*$/.test(model || '') &&
      (args.length===7 || (args.length===9 && projectFlag==='--project' && fixture)), '需指定 --provider codebuddy --model <模型> [--project <可信样例目录>]');
    const {cases,config}=plan(a,b);
    if (fixture) require('./codebuddy-project.cjs').load(fixture);
    config.providers=[{id:'codebuddy-cli:'+model,config:{model,project:fixture?tree(fixture):null}}];
    save(out,'config.json',config);
    save(out,'cases.json',cases);
    const results=require('./codebuddy.cjs').run({out,config,skillDir:c,fixture});
    return ingest(out,out,results.map(r=>path.join(out,r.source.file)),op,results);
  }
  if (op === 'plan' || op === 'live') {
    assert(
      op === 'live' ? args.length === 3 : [1, 2].includes(args.length),
      '需指定题库和可选题号，live 还需题号与 Skill 目录'
    );
    const { cases, config } = plan(a, b);
    for (const [k, v] of Object.entries({ cases, config })) save(out, k + '.json', v);
    if (op === 'plan') return seal(out, op, planFiles, { total: cases.length });
    const file = require('./pf-runner.cjs').runLive({ out, config, skillDir: path.resolve(c) });
    return ingest(out, out, [file], op);
  }
  if (op === 'import' && b) {
    verify(a, ['plan', 'live'], planFiles);
    assert(!get(a,'config').providers[0].id.startsWith('codebuddy-cli:'),'CodeBuddy 请用 pf rescore 复核原始证据');
    return ingest(
      out,
      a,
      args.slice(1).map((p) => path.resolve(p)),
      op
    );
  }
  if (op === 'pair' && args.length === 3) return pair(out, a, b, c);
  if (op === 'grade' && b) return grade(out, a, args.slice(1));
  throw Error('使用 pf plan / live / import / pair / grade，详见 --help');
}
module.exports = { dispatch, plan };
