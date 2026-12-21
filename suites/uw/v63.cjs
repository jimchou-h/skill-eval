// Local directory swap. Both upgrade and rollback archive the outgoing version.
const fs = require('node:fs');
const p = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { tree, verifyTree, check } = require('../../lib/files.cjs');
const name = 'unified-dev-workflow';
const original = p.join(__dirname, 'experiments/supervisor/baseline', name);
const release = p.join(__dirname, 'candidates/V6.3');
function normal(dir) {
  assert(
    fs.lstatSync(dir).isDirectory() && p.relative(fs.realpathSync.native(dir), dir) === '',
    '需要真实目录，不能使用重定向路径 ' + dir
  );
}
function stageFiles(source, staged, expected) {
  for (const file of Object.keys(expected)) {
    const target = p.join(staged, file);
    fs.mkdirSync(p.dirname(target), { recursive: true });
    fs.copyFileSync(p.join(source, file), target, fs.constants.COPYFILE_EXCL);
  }
  verifyTree(staged, expected);
}
function swap(root, action, id) {
  const skills = p.join(root, 'skills'),
    live = p.join(skills, name);
  const backups = p.join(root, 'backups', name);
  for (const dir of [root, skills, live, p.join(root, 'backups'), backups]) normal(dir);
  const restore = action === 'rollback';
  assert(restore ? /^before-V6\.3-[a-zA-Z0-9]{6}$/.test(id || '') : action === 'install' && !id);
  const source = restore ? p.join(backups, id, name) : release;
  if (restore) normal(p.dirname(source));
  normal(source);
  const current = tree(release);
  const initial = { ...current, 'SKILL.md': '78d331723b056d996da15f0b612e244432d6574b70d9d12308daac53dbb0bfad' };
  const isInitial = (dir) => tree(dir)['SKILL.md'] === initial['SKILL.md'];
  const before = isInitial(live) ? initial : restore ? current : tree(original);
  const after = restore ? (isInitial(source) ? initial : tree(original)) : current;
  verifyTree(live, before);
  verifyTree(source, after);
  const archive = fs.mkdtempSync(p.join(backups, restore ? 'saved-V6.3-' : 'before-V6.3-'));
  const staged = p.join(archive, 'stage', name),
    previous = p.join(archive, name);
  stageFiles(source, staged, after);
  check(staged, { siblings: skills });
  fs.writeFileSync(p.join(archive, 'hashes.json'), JSON.stringify({ before, after }, null, 2));
  verifyTree(live, before);
  fs.renameSync(live, previous);
  let activated = false;
  try {
    verifyTree(previous, before);
    fs.renameSync(staged, live);
    activated = true;
    verifyTree(live, after);
    check(live, { siblings: skills });
  } catch (err) {
    if (activated) fs.renameSync(live, staged);
    fs.renameSync(previous, live);
    throw err;
  }
  return { action, live, archive, files: Object.keys(after).length };
}
if (require.main === module) {
  const [, , action, id, ...rest] = process.argv;
  assert(!rest.length);
  console.log(JSON.stringify(swap(p.join(os.homedir(), '.agents'), action, id)));
}
module.exports = { swap, release, original, name, stageFiles };
