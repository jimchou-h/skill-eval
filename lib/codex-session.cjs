'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

// Read just the metadata line of unrelated threads. Never follow directory links.
function header(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const bytes = Buffer.alloc(16384);
    const parts = [];
    for (;;) {
      const size = fs.readSync(fd, bytes);
      const end = bytes.subarray(0, size).indexOf(10);
      parts.push(Buffer.from(bytes.subarray(0, end < 0 ? size : end)));
      if (!size || end >= 0) break;
    }
    const row = JSON.parse(
      Buffer.concat(parts)
        .toString()
        .replace(/^\uFEFF/, '')
    );
    if (row.type === 'session_meta') return row.payload;
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
  } finally {
    fs.closeSync(fd);
  }
}

function index(dir) {
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const dirs = dir ? [dir] : ['sessions', 'archived_sessions'].map((n) => path.join(home, n));
  const children = new Map(),
    threads = new Map();
  function walk(folder) {
    for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, item.name);
      if (item.isDirectory()) walk(file);
      if (!item.isFile() || !item.name.endsWith('.jsonl')) continue;
      const meta = header(file);
      if (
        !meta?.id ||
        meta.thread_source === 'guardian_review' ||
        meta.source?.subagent?.other === 'guardian'
      )
        continue;
      const spawn = meta.source?.subagent?.thread_spawn;
      const parent = meta.parent_thread_id || spawn?.parent_thread_id;
      if (!threads.has(meta.id)) threads.set(meta.id, []);
      threads
        .get(meta.id)
        .push({
          file,
          id: meta.id,
          parent,
          agent: meta.agent_path || spawn?.agent_path,
          started: Date.parse(meta.timestamp),
        });
      if (!children.has(parent)) children.set(parent, new Set());
      children.get(parent).add(meta.id);
    }
  }
  for (const folder of dirs) if (dir || fs.existsSync(folder)) walk(folder);
  return { children, threads };
}

// Candidate lookup never guesses which Change was approved or which turn delivered it.
function recent(dir) {
  const { threads, children } = index(dir);
  return [...threads.values()]
    .filter(
      ([t]) =>
        !t.parent && children.has(t.id) && /^[a-f0-9-]{36}$/i.test(t.id) && Number.isFinite(t.started)
    )
    .sort(([a], [b]) => b.started - a.started)
    .slice(0, 5)
    .map(([t]) => {
      const completed = [];
      for (const line of fs.readFileSync(t.file, 'utf8').split('\n')) {
        if (!line.includes('"task_complete"')) continue;
        const row = decode(line);
        if (
          row?.type === 'event_msg' &&
          row.payload?.type === 'task_complete' &&
          Number.isFinite(Date.parse(row.timestamp))
        )
          completed.push(new Date(row.timestamp).toISOString());
      }
      return {
        id: t.id,
        started: new Date(t.started).toISOString(),
        children: children.get(t.id).size,
        completed,
      };
    });
}

function discover(root, dir) {
  const { threads, children } = index(dir);
  assert(threads.has(root), '未找到指定的 Codex 主线程，请核对 ID 与日志目录');
  const selected = new Set([root]);
  for (const id of selected) for (const child of children.get(id) || []) selected.add(child);
  return Array.from(selected, (id) => {
    const entries = threads.get(id);
    assert.equal(entries.length, 1, '同一线程有多个日志分片，请用 --dir 指定单份记录的目录');
    return entries[0];
  });
}

function decode(value) {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function amounts(u) {
  const values = [u?.input_tokens, u?.cached_input_tokens, u?.output_tokens];
  if (!values.every((v) => Number.isSafeInteger(v) && v >= 0) || values[1] > values[0]) return null;
  return { input: values[0], cached: values[1], output: values[2] };
}

// A source may emit both protocols for one response. Pick one per thread, never add both.
function scan(thread, from, to) {
  const { id, file } = thread;
  const rows = fs
    .readFileSync(file, 'utf8')
    .replace(/^\uFEFF/, '')
    .split('\n');
  const calls = new Map(),
    seen = new Map(),
    snapshots = new Set();
  const events = [],
    spawns = [],
    records = [],
    legacy = [];
  let previous,
    invalidRows = 0,
    incomplete = false;
  for (const [i, line] of rows.entries()) {
    if (!line.trim()) continue;
    const row = decode(line),
      r = row?.payload,
      ms = Date.parse(row?.timestamp);
    if (!r || !Number.isFinite(ms)) {
      invalidRows++;
      continue;
    }
    if (row.type === 'session_meta' || ms > to) continue;
    if (row.type === 'token_usage_record' && r.thread_id && r.thread_id !== id) {
      if (ms >= from) incomplete = true;
      continue;
    }
    const event = { ms, line: i + 1 };
    if (row.type === 'event_msg' && r.type === 'token_count' && r.info) {
      const total = amounts(r.info.total_token_usage);
      const key = JSON.stringify(total);
      if (total && snapshots.has(key)) continue;
      if (total) snapshots.add(key);
      const last = amounts(r.info.last_token_usage);
      if (ms >= from) {
        if (
          !total ||
          !last ||
          Object.keys(total).some((k) => total[k] - (previous?.[k] || 0) !== last[k])
        )
          incomplete = true;
        if (last) legacy.push({ ...event, usage: last });
      }
      previous = total;
      continue;
    }
    if (ms < from) continue;
    if (row.type === 'token_usage_record') {
      const usage = amounts(r.usage);
      if (!usage) {
        invalidRows++;
        continue;
      }
      if (!r.response_id) incomplete = true;
      else if (seen.has(r.response_id)) {
        assert.deepEqual(seen.get(r.response_id), usage, '同一响应的用量记录冲突');
        continue;
      }
      seen.set(r.response_id, usage);
      records.push({ ...event, usage });
    } else if (
      row.type === 'event_msg' &&
      ['task_started', 'task_complete', 'turn_aborted'].includes(r.type)
    ) {
      events.push({ ...event, kind: r.type });
    } else if (row.type === 'response_item') {
      if (['function_call', 'custom_tool_call'].includes(r.type)) {
        const args = decode(r.arguments);
        const call = { ...event, kind: 'call', name: r.name, timeout: args?.timeout_ms };
        if (r.name === 'spawn_agent') {
          call.fork = args?.fork_turns;
          spawns.push(call);
        }
        if (['exec', 'exec_command', 'shell', 'shell_command'].includes(r.name)) {
          const raw = r.input ?? r.arguments;
          if (typeof raw === 'string' && raw.trim())
            call.signature = createHash('sha256')
              .update(r.name + '\n' + raw)
              .digest('hex');
        }
        calls.set(r.call_id, call);
        events.push(call);
      } else if (['function_call_output', 'custom_tool_call_output'].includes(r.type)) {
        const call = calls.get(r.call_id);
        if (!call) continue;
        calls.delete(r.call_id);
        if (call.name === 'wait_agent') {
          const out = decode(r.output);
          events.push({
            ...event,
            kind: 'wake',
            timeout: call.timeout,
            timedOut: out?.timed_out,
            aborted: r.output === 'aborted before dispatch',
          });
        } else if (call.name === 'spawn_agent') {
          const out = decode(r.output);
          call.child = out?.agent_id || out?.task_name;
          call.aborted = r.output === 'aborted before dispatch';
        }
      }
    }
  }
  const usage = records.length ? records : legacy;
  // Preserve missing evidence when an active or clipped task has not reported usage.
  let active = false,
    measured = false;
  events.push(...usage);
  events.sort((a, b) => a.line - b.line);
  for (const e of events) {
    if (e.kind === 'task_started') {
      if (active && !measured) incomplete = true;
      active = true;
      measured = false;
    }
    if (e.usage) measured = true;
    if (e.kind === 'task_complete' || e.kind === 'turn_aborted') {
      if (active && !measured) incomplete = true;
      active = false;
    }
  }
  if (active) incomplete = true;
  if (
    records.length &&
    legacy.length &&
    (records.length !== legacy.length ||
      records.some((r, i) => Object.keys(r.usage).some((k) => r.usage[k] !== legacy[i].usage[k])))
  )
    incomplete = true;
  if ([...calls.values()].some((c) => c.name === 'wait_agent')) incomplete = true;
  return {
    thread,
    events,
    spawns,
    invalidRows,
    incomplete: incomplete || invalidRows > 0 || !usage.length,
  };
}

module.exports = { discover, scan, recent };
