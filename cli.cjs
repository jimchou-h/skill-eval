'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const files = require('./lib/files.cjs');
const { save, json, hash, csv, check } = files;
const api = require('./lib/cases.cjs');

const help = [
  'node cli.cjs --stdout <check|propose|eval|prompts|grade|p3|compare|pf plan> ...',
  'node cli.cjs --stdout propose <skill-dir> [count]',
  'node cli.cjs --stdout p3 behavior --recent [--dir <logs>]',
  'node cli.cjs p3 behavior <thread-id> [--dir <logs>] [--from <ISO>] [--to <ISO>] [--previous <run-dir>]',
  'node cli.cjs p3 calibrate | p3 measure <attempts.json>',
  'node cli.cjs compare uw <old> <new> [--live | --runs <old-dir> <new-dir> | --review <pending-dir> <votes.txt> [second.txt [tie.txt]]]',
  'node cli.cjs check <skill-dir> [siblings-dir]',
  'node cli.cjs prompts <cases.json>',
  'node cli.cjs eval <cases.json> <answers.json> [--skill <skill-dir>]',
  'node cli.cjs archive list <skill>',
  'node cli.cjs archive review <skill> <run-id> <scores.json>',
  'node cli.cjs archive promote <skill> <run-id>',
  'node cli.cjs pair <cases.json> <left.json> <right.json>',
  'node cli.cjs grade <pair-run-dir> <judge.txt> [...]',
  'node cli.cjs grade <pair-run-dir> --review <first.txt> <second.txt> [tie.txt]',
  'node cli.cjs run <trusted-adapter.cjs> [args...]',
  'node cli.cjs pf plan <uw|uw-p0|uw-p11|cases.json> [id,id,...|all]',
  'node cli.cjs pf live <uw|uw-p0|uw-p11|cases.json> <id,id,...|all> <skill-dir>',
  'node cli.cjs pf live <suite> <ids|all> <skill-dir> --provider codebuddy --model <id> [--project <trusted-dir>]',
  'node cli.cjs pf study <live-dir> <live-dir> [...]',
  'node cli.cjs pf benchmark <labeled.json>',
  'node cli.cjs pf compare <study-dir> <judge1.txt> <judge2.txt> [tie.txt]',
  'node cli.cjs pf import <plan-dir> <results.json> [...]',
  'node cli.cjs pf rescore <codebuddy-live-dir>',
  'node cli.cjs pf team <trusted-tasks.json> <ids|all> <skill-dir|-> --model <id>',
  'node cli.cjs pf team-compare <team-run-dir> <team-run-dir> [...]',
  'node cli.cjs pf team-study <first-run-dirs...> --round <next-run-dirs...> [...]',
  'node cli.cjs pf pair <plan-dir> <baseline.json> <import-or-live-dir>',
  'node cli.cjs pf grade <pair-dir> <judge.txt> [...]',
].join('\n');

function dispatch(cmd, args, out) {
  const [a, b, c] = args;
  const arity = (min, max = min) => assert(args.length >= min && args.length <= max, help);
  switch (cmd) {
    case 'propose':
      arity(1,2);
      return require('./lib/archive.cjs').propose(a,b);
    case 'archive':
      return require('./lib/archive.cjs').command(args,out);
    case 'p3':
      if (a === 'behavior') return require('./lib/behavior.cjs').run(args.slice(1),out);
      if (a === 'calibrate') {
        arity(1);
        return require('./suites/uw/calibration3.cjs').run();
      }
      assert(a === 'measure', help);
      arity(2);
      return require('./lib/delivery.cjs').summarize(json(b));
    case 'compare':
      return require('./lib/version.cjs').run(out, args);
    case 'pf':
      return require('./lib/pf.cjs').dispatch(args, out);
    case 'check': {
      arity(1, 2);
      const result = check(a, { siblings: b });
      save(out, 'files.json', result);
      return {
        files: Object.keys(result.files).length,
        repository: result.repository,
        markdownBytes: result.bytes,
        links: result.links,
        externalUnchecked: b ? [] : result.external,
      };
    }
    case 'prompts': {
      arity(1);
      const tasks = api.prompts(json(a));
      save(out, 'prompts.json', tasks);
      return { tasks: tasks.length, casesHash: hash(a) };
    }
    case 'eval': {
      arity(2);
      const result = api.evaluate(json(a), json(b));
      save(out, 'assertions.json', result.rows);
      return {
        passed: result.passed,
        total: result.total,
        ok: result.passed === result.total,
        casesHash: hash(a),
        answersHash: hash(b),
      };
    }
    case 'pair': {
      arity(3);
      const { key, blind } = api.pair(json(a), json(b), json(c));
      save(out, 'blind.json', blind);
      save(out, 'key.json', key);
      return {
        pairs: key.length,
        sourceHashes: [a, b, c].map(hash),
        keyHash: hash(path.join(out, 'key.json')),
        blindHash: hash(path.join(out, 'blind.json')),
      };
    }
    case 'grade': {
      arity(2, Infinity);
      const file = (name) => path.join(a, name + '.json');
      const meta = json(file('result'));
      assert.equal(meta.command, 'pair');
      for (const name of ['blind', 'key'])
        assert.equal(hash(file(name)), meta[name + 'Hash'], name + ' 已改变');
      const review = require('./lib/review.cjs').collect(out,json(file('key')),json(file('blind')),args.slice(1));
      if (!review.rows) return review;
      const {rows,...details} = review;
      save(out, 'grades.json', rows);
      save(out, 'grades.csv', csv(rows));
      return { sourceHashes: meta.sourceHashes, ...details, ...api.summarize(rows) };
    }
    case 'run':
      arity(1, Infinity);
      return require(path.resolve(a)).run({ out, args: args.slice(1), files, api });
    default:
      throw Error(help);
  }
}

function main([cmd, ...args]) {
  if (cmd !== '--stdout' && args.at(-1) === '--stdout') {
    args.pop();
    return main(['--stdout', cmd, ...args]);
  }
  if (cmd === '--stdout') {
    const out = new Map();
    cmd = args.shift();
    try {
      assert(['check','propose','eval','prompts','grade','p3'].includes(cmd) ||
        (cmd === 'compare' && args.length === 3 && args[0] === 'uw' &&
          ['V6.2 V6.2.1','V6.2.1 V6.2.2'].includes(args.slice(1).join(' '))) ||
        (cmd === 'pf' && args[0] === 'plan'), '只读模式不支持此命令');
      const result = dispatch(cmd,args,out);
      const artifacts = Object.fromEntries([...out].filter(([k]) =>
        ['config.json','assertions.json','prompts.json','grades.json','disputed.json','gate.json','report.md'].includes(k)));
      console.log(JSON.stringify({ok:true,...result,command:cmd,exitCode:result.ok===false?1:0,artifacts}));
      if (result.ok === false) process.exitCode = 1;
    } catch (e) {
      console.log(JSON.stringify({ok:false,command:cmd,exitCode:2,error:e.message}));
      process.exitCode = 2;
    }
    return;
  }
  if (!cmd || ['help', '--help', '-h'].includes(cmd)) return console.log(help);
  const root = path.join(__dirname, 'runs');
  fs.mkdirSync(root, { recursive: true });
  const out = fs.mkdtempSync(path.join(root, new Date().toISOString().replace(/[:.]/g, '-') + '-'));
  console.log(out);
  const meta = { command: cmd, node: process.version, started: new Date().toISOString() };
  try {
    const archive = require('./lib/archive.cjs');
    let skill;
    if (args.at(-2) === '--skill' && (['eval','pair','grade'].includes(cmd) ||
        (cmd === 'pf' && ['plan','import','grade','pair'].includes(args[0])))) {
      skill = args.pop();
      args.pop();
    }
    const context = archive.prepare(cmd,args,skill);
    const result = dispatch(cmd, args, out);
    assert(result && typeof result === 'object' && !result.then, '适配器必须同步返回结果对象');
    try {
      archive.finish(context,out,result,args);
    } catch (error) {
      save(out,'evaluation.json',result);
      throw new Error('评测产物已保留，归档失败 ' + error.message, {cause:error});
    }
    save(out, 'result.json', { ...meta, ok: true, ...result });
    if (result.ok === false) process.exitCode = 1;
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    save(out, 'error.json', { ...meta, ok: false, error: error.stack });
    console.error(error.message);
    process.exitCode = 2;
  }
}
main(process.argv.slice(2));
