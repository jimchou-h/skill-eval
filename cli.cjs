'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const files = require('./lib/files.cjs');
const { save, json, hash, lines, csv, check } = files;
const api = require('./lib/cases.cjs');

const help = [
  'node cli.cjs check <skill-dir> [siblings-dir]',
  'node cli.cjs prompts <cases.json>',
  'node cli.cjs eval <cases.json> <answers.json>',
  'node cli.cjs pair <cases.json> <left.json> <right.json>',
  'node cli.cjs grade <pair-run-dir> <judge.txt> [...]',
  'node cli.cjs run <trusted-adapter.cjs> [args...]',
].join('\n');

function dispatch(cmd, args, out) {
  const [a, b, c] = args;
  const arity = (min, max = min) => assert(args.length >= min && args.length <= max, help);
  switch (cmd) {
    case 'check': {
      arity(1, 2);
      const result = check(a, { siblings: b });
      save(out, 'files.json', result);
      return {
        files: Object.keys(result.files).length,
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
      const rows = api.grade(json(file('key')), args.slice(1).flatMap(lines));
      save(out, 'grades.json', rows);
      save(out, 'grades.csv', csv(rows));
      return { sourceHashes: meta.sourceHashes, ...api.summarize(rows) };
    }
    case 'run':
      arity(1, Infinity);
      return require(path.resolve(a)).run({ out, args: args.slice(1), files, api });
    default:
      throw Error(help);
  }
}

function main([cmd, ...args]) {
  if (!cmd || ['help', '--help', '-h'].includes(cmd)) return console.log(help);
  const root = path.join(__dirname, 'runs');
  fs.mkdirSync(root, { recursive: true });
  const out = fs.mkdtempSync(path.join(root, new Date().toISOString().replace(/[:.]/g, '-') + '-'));
  console.log(out);
  const meta = { command: cmd, node: process.version, started: new Date().toISOString() };
  try {
    const result = dispatch(cmd, args, out);
    assert(result && typeof result === 'object' && !result.then, '适配器必须同步返回结果对象');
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
