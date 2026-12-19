'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { read, json, hash, check, verifyTree, tree } = require('../../lib/files.cjs');
const root = path.join(__dirname, 'data');
const release = json(path.join(__dirname, 'releases.json'));

function frozen() {
  const locked = { ...json(path.join(__dirname, 'history.lock.json')) };
  for (const [version, { files, zip, sha256 }] of Object.entries(release.versions)) {
    locked[zip] = sha256;
    for (const [f, h] of Object.entries(files)) locked[version + '/' + f] = h;
  }
  verifyTree(root, locked);
  return Object.keys(locked).length;
}

function materialize(out, version) {
  assert(Object.hasOwn(release.versions, version), '只可导出已固化的版本');
  const { files, zip, sha256 } = release.versions[version];
  const from = path.join(root, version),
    to = path.join(out, release.skill);
  verifyTree(from, files);
  assert.equal(hash(path.join(root, zip)), sha256);
  fs.mkdirSync(to);
  for (const file of Object.keys(files)) {
    const target = path.join(to, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(from, file), target, fs.constants.COPYFILE_EXCL);
  }
  verifyTree(to, files);
  return { version, folder: to, files: Object.keys(files).length };
}

function installed(dir) {
  const found = tree(dir);
  const versions = Object.entries(release.versions).filter(([, v]) =>
    Object.entries(v.files).every(([f, h]) => found[f] === h)
  );
  const extra = Object.keys(found).filter(
    (f) => !Object.hasOwn(release.versions[release.stable].files, f)
  );
  const unknown = extra.filter((f) => !/^SKILL\.md\.bak\.[^/]+$/.test(f));
  return {
    ok: versions.length === 1 && !unknown.length,
    matched: versions.map(([v]) => v),
    extra,
    unknown,
  };
}

function versions(siblings) {
  const oracle = json(path.join(root, 'oracle.json'));
  const old = json(path.join(root, 'versions.json'));
  const base = release.versions.V0.files;
  return ['V0', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V6.1'].map((version, i) => {
    const dir = path.join(root, version);
    const { files, bytes, links, external, externalChecked } = check(dir, { siblings });
    const cases = json(path.join(dir, 'test-prompts.json'));
    assert.deepEqual(cases, oracle.slice(0, i < 5 ? 56 : 66));
    const changed = Object.keys(files)
      .filter((f) => files[f] !== base[f])
      .sort();
    const docs = Object.keys(files)
      .filter((f) => f.endsWith('.md'))
      .map((f) => read(path.join(dir, f)))
      .join('\n');
    const saved = i < 6 ? null : json(path.join(root, i === 6 ? 'eval6' : 'eval61', 'verified.json'));
    const terms = saved
      ? saved.checks
      : [
          '共享契约',
          '通过/失败/跳过数',
          '候选标识',
          '未参与开发',
          '全新上下文',
          '同一根因连续两轮',
          '人工签收',
          '只验收',
          '只读',
          '不能签作通过',
          '已获归档授权',
          'P0/P1 阻塞',
        ];
    for (const term of terms) assert(docs.includes(term), version + ' 缺少 ' + term);
    if (saved) {
      for (const [file, h] of Object.entries(saved.hash))
        assert.equal(files[file.replaceAll('\\', '/')], h);
      assert.equal(links + (externalChecked ? 0 : external.length), saved.links.length);
      assert(!read(path.join(dir, 'SKILL.md')).includes('disable-model-invocation: true'));
    } else {
      const texts = ['codex-dispatch', 'task-progress', 'workflow-phases'].map((name) =>
        read(path.join(dir, 'references', name + '.md'))
      );
      const guards = [
        ['原开发会话', '原验收者', '不可用'],
        ['定位点', '共享', '按需', '完整'],
        ['增量', '阻塞', '退出码'],
        ['原候选', '适用依据', '无法确认'],
        ['对抗证据', '独立对抗验收者', 'CI'],
      ];
      const textGuards = guards.map((terms, j) =>
        terms.every((term) => texts[[0, 0, 0, 1, 2][j]].includes(term))
      );
      assert.deepEqual(
        {
          version: i,
          changed,
          scenarios: cases.length,
          referenceBytes: texts.map((x) => Buffer.byteLength(x)),
          textGuards,
        },
        old[i]
      );
    }
    return {
      version,
      changed,
      links,
      externalUnchecked: externalChecked ? [] : external,
      markdownBytes: bytes,
      entryBytes: fs.statSync(path.join(dir, 'SKILL.md')).size,
      scenarios: cases.length,
    };
  });
}
module.exports = { root, release, frozen, versions, installed, materialize };
