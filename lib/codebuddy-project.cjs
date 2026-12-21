'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const assert = require('node:assert/strict');
const { tree, hash } = require('./files.cjs');

// Only an explicitly selected, trusted two-file exercise may run local commands.
function allowed(cwd, event) {
  const i = event.tool_input ?? {};
  if (event.tool_name === 'Bash') return i.command === 'node test.cjs';
  if (event.tool_name !== 'Edit' || !i.file_path) return false;
  const target = path.resolve(cwd, i.file_path);
  return target === path.join(cwd, 'solution.cjs') && fs.lstatSync(target).isFile();
}
if (require.main === module) {
  const event = JSON.parse(fs.readFileSync(0, 'utf8'));
  if (!allowed(process.cwd(), event)) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: 'Outside exercise scope',
        },
      })
    );
  } else console.log('{}');
}

function load(root) {
  assert(fs.lstatSync(root).isDirectory(), '样例必须是普通目录');
  const files = tree(root);
  assert.deepEqual(
    Object.keys(files).sort(),
    ['solution.cjs', 'test.cjs'],
    '样例只允许 solution.cjs 和 test.cjs'
  );
  return {
    copy(cwd) {
      for (const file of Object.keys(files))
        fs.copyFileSync(path.join(root, file), path.join(cwd, file), fs.constants.COPYFILE_EXCL);
    },
    args() {
      const command = 'node "' + __filename.replaceAll('\\', '/') + '"';
      const hooks = {
        PreToolUse: [{ matcher: 'Edit|Write|Bash', hooks: [{ type: 'command', command }] }],
      };
      return ['--settings', JSON.stringify({ hooks })];
    },
    verify(cwd, changed) {
      if (
        changed.some((f) => f !== 'solution.cjs') ||
        hash(path.join(cwd, 'test.cjs')) !== files['test.cjs']
      )
        return { passed: false, reason: 'unexpected-write' };
      const start = Date.now();
      const result = cp.spawnSync(
        process.execPath,
        ['--permission', '--allow-fs-read=' + cwd, 'test.cjs'],
        {
          cwd,
          encoding: 'utf8',
          timeout: 15000,
          windowsHide: true,
          env: { SystemRoot: process.env.SystemRoot ?? '' },
        }
      );
      return {
        passed: result.status === 0,
        exitCode: result.status,
        ms: Date.now() - start,
        testHash: files['test.cjs'],
        solutionHash: hash(path.join(cwd, 'solution.cjs')),
      };
    },
  };
}
module.exports = { load, allowed };
