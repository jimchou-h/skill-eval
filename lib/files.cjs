'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const json = (file) => JSON.parse(read(file));
const lines = (file) => read(file).trim().split(/\r?\n/);
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function tree(root) {
  const files = Object.create(null);
  function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else {
        assert(e.isFile(), '不支持链接或特殊文件 ' + p);
        files[path.relative(root, p).split(path.sep).join('/')] = hash(p);
      }
    }
  }
  walk(root);
  return files;
}

function verifyTree(root, expected) {
  const actual = tree(root);
  const diff = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].filter(
    (f) => actual[f] !== expected[f]
  );
  assert(!diff.length, '文件缺失、新增或哈希不符 ' + diff.slice(0, 10).join(', '));
}

function check(dir, { siblings } = {}) {
  const files = tree(dir);
  assert(files['SKILL.md'], '缺少 SKILL.md');
  const header = read(path.join(dir, 'SKILL.md')).match(/^---\r?\n([\s\S]+?)\r?\n---(?:\r?\n|$)/);
  assert(
    header && /^name:[ \t]*\S/m.test(header[1]) && /^description:[ \t]*\S/m.test(header[1]),
    '需要 name 和 description'
  );
  let links = 0,
    bytes = 0;
  const external = [];
  for (const file of Object.keys(files).filter((f) => f.endsWith('.md'))) {
    const p = path.resolve(dir, file);
    bytes += fs.statSync(p).size;
    const doc = read(p).replace(/^\x60{3}.*?^\x60{3}[ \t]*\r?$/gms, '');
    for (const [, ref, anchor] of doc.matchAll(/\]\(([^)#]*)(?:#([^)]+))?\)/g)) {
      if (/^(?:[a-z]+:|\/\/)/i.test(ref)) continue;
      let target = ref ? path.resolve(path.dirname(p), decodeURIComponent(ref)) : p;
      const rel = path.relative(dir, target);
      if (rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
        external.push(ref);
        if (!siblings) continue;
        target = path.resolve(siblings, path.basename(dir), rel);
        const local = path.relative(siblings, target);
        assert(
          local !== '..' && !local.startsWith('..' + path.sep) && !path.isAbsolute(local),
          '超出同级目录 ' + ref
        );
      }
      assert(fs.existsSync(target), file + ' 缺少链接目标 ' + ref);
      if (anchor) {
        const name = decodeURIComponent(anchor);
        const headings = [...read(target).matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => m[1].trim());
        assert(
          headings.some((h) => h === name || h.toLowerCase().replace(/\s+/g, '-') === name),
          file + ' 找不到标题 ' + name
        );
      }
      links++;
    }
  }
  return { files, bytes, links, external, externalChecked: !!siblings };
}

function save(dir, name, value) {
  const content = typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n';
  fs.writeFileSync(path.join(dir, name), content, { flag: 'wx' });
}
function csv(rows) {
  const quote = (x) => '"' + String(x).replaceAll('"', '""') + '"';
  const names = Object.keys(rows[0]);
  return (
    '\ufeff' +
    [names, ...rows.map((row) => names.map((k) => row[k]))]
      .map((row) => row.map(quote).join(','))
      .join('\r\n')
  );
}
module.exports = { read, json, lines, hash, tree, verifyTree, check, save, csv };
