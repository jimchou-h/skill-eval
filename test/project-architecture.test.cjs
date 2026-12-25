'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const { prompts, pair, grade } = require('../lib/cases.cjs');
const { groupCases } = require('../suites/project-architecture/sync.cjs');
const { verify } = require('../suites/project-architecture/baselines/verify.cjs');
const suite = join(__dirname,'../suites/project-architecture');
const read = name => JSON.parse(readFileSync(join(suite,name+'.json'),'utf8'));
const modes = ['review','record','revisit'];
const current = modes.flatMap(m=>read(m+'/cases'));

test('五组题可独立导出、匿名对照与还原评分，不向答题者发送判据', () => {
  for (const name of [...modes.map(m=>m+'/cases'),'historical/design','historical/review']) {
    const rows = read(name);
    const tasks = prompts(rows);
    assert.deepEqual(tasks, rows.map(({id,prompt})=>({id,prompt})));
    const answers = tasks.map(({id})=>({id,answer:'左'}));
    const {key,blind} = pair(rows,answers,answers.map(({id})=>({id,answer:'右'})),()=>1);
    const grades = grade(key,blind.map(x=>x.n+' 1 2 合成评分'));
    assert(grades.every(g=>g.left===2 && g.right===1));
  }
  assert.equal(read('historical/design').length,6);
  assert.equal(read('historical/review').length,12);
});

test('三模式分组只保留公开字段，拒绝重复、未知模式和敏感输入', () => {
  const rows = current.map(t=>({...t,id:Number(t.id),source:'private fixture'}));
  const groups = groupCases(rows);
  assert.deepEqual(modes.flatMap(m=>groups[m]),current);
  assert.throws(()=>groupCases([...rows,rows[0]]));
  for (const prompt of ['unexpected mode','review C:/Users/example','record api_key=secret','review diff --git a/b']) {
    assert.throws(()=>groupCases([...rows,{id:99,prompt,expected:'拒绝'}]));
  }
});

test('同步可离线复现，源题漂移可检出且 check 不改写目标', t => {
  const tmp = mkdtempSync(join(tmpdir(),'architecture-sync-'));
  t.after(()=>rmSync(tmp,{recursive:true,force:true}));
  const source = join(tmp,'skills/project-architecture');
  mkdirSync(source,{recursive:true});
  const file = join(source,'test-prompts.json');
  const run = ()=>spawnSync(process.execPath,[join(suite,'sync.cjs'),'check',tmp],{encoding:'utf8'});
  writeFileSync(file,JSON.stringify(current));
  assert.equal(run().status,0);
  writeFileSync(file,JSON.stringify(current.map(t=>({...t,expected:t.expected+'变动'}))));
  assert.equal(run().status,1);
  assert.deepEqual(modes.flatMap(m=>read(m+'/cases')),current);
});

test('四轮历史数据独立复算，不依赖私有 runs',()=>verify());
