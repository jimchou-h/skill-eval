'use strict';

function summarize(attempts) {
  if (!Array.isArray(attempts)) throw new TypeError('attempts must be an array');
  if (!attempts.length) throw new Error('尝试记录为空，无法统计成本');
  const ids = new Set(),
    records = new Map(),
    missing = new Set(),
    allSessions = new Set();
  let accepted = 0,
    rework = 0,
    known = 0,
    missed = 0,
    elapsed = 0,
    timed = true,
    complete = true;
  for (const a of attempts) {
    if (!a || typeof a.id !== 'string' || !a.id || ids.has(a.id))
      throw new Error('duplicate or invalid attempt id');
    ids.add(a.id);
    if (
      typeof a.accepted !== 'boolean' ||
      !Number.isFinite(a.startMs) ||
      (a.endMs != null && (!Number.isFinite(a.endMs) || a.endMs < a.startMs)) ||
      (a.accepted && a.endMs == null)
    )
      throw new Error('invalid attempt timing or acceptance');
    for (const k of ['rework', 'known', 'missed'])
      if (!Number.isInteger(a[k]) || a[k] < 0) throw new Error(`invalid ${k}`);
    if (
      a.missed > a.known ||
      !Array.isArray(a.sessions) ||
      !Array.isArray(a.usage) ||
      a.sessions.some((s) => typeof s !== 'string' || !s)
    )
      throw new Error('invalid coverage');
    if (a.endMs == null) {
      timed = false;
      complete = false;
    } else elapsed += a.endMs - a.startMs;
    accepted += Number(a.accepted);
    rework += a.rework;
    known += a.known;
    missed += a.missed;
    const sessions = new Set(a.sessions),
      observed = new Set();
    if (sessions.size !== a.sessions.length) throw new Error('duplicate session');
    for (const session of sessions) {
      if (allSessions.has(session)) throw new Error('session reused across attempts');
      allSessions.add(session);
    }
    if (a.usage.some((u) => u.scope === 'aggregate') && a.usage.length > 1)
      throw new Error('aggregate overlaps other usage');
    for (const u of a.usage) {
      if (!u || typeof u.id !== 'string' || !u.id || !sessions.has(u.session))
        throw new Error('invalid usage identity');
      for (const k of ['input', 'cached', 'output'])
        if (!Number.isSafeInteger(u[k]) || u[k] < 0) throw new Error(`invalid usage ${k}`);
      if (u.cached > u.input) throw new Error('cached exceeds input');
      const signature = JSON.stringify([
        u.session,
        u.input,
        u.cached,
        u.output,
        u.scope || 'detail',
      ]);
      if (records.has(u.id) && records.get(u.id).signature !== signature)
        throw new Error('conflicting usage id');
      records.set(u.id, {
        signature,
        input: u.input,
        cached: u.cached,
        output: u.output,
        aggregate: u.scope === 'aggregate',
      });
      observed.add(u.session);
    }
    for (const s of sessions) if (!observed.has(s)) missing.add(s);
    if (
      a.usageComplete !== true ||
      sessions.size === 0 ||
      [...sessions].some((s) => !observed.has(s))
    )
      complete = false;
  }
  if ([...records.values()].some((u) => u.aggregate) && records.size > 1)
    throw new Error('aggregate overlaps other usage');
  const usage = { input: 0, cached: 0, output: 0, complete };
  for (const u of records.values()) for (const k of ['input', 'cached', 'output']) usage[k] += u[k];
  return {
    attempts: attempts.length,
    accepted,
    deliveryRate: attempts.length ? accepted / attempts.length : null,
    wallClockMs: timed && attempts.length ? elapsed : null,
    rework,
    known,
    missed,
    knownMissRate: known ? missed / known : null,
    usage,
    missingSessions: [...missing],
    tokensPerDelivery: complete && accepted ? (usage.input + usage.output) / accepted : null,
  };
}

function gate({ critical = [], missingRequired = [], unresolved = [], observations = [] } = {}) {
  for (const list of [critical, missingRequired, unresolved, observations])
    if (!Array.isArray(list)) throw new TypeError('gate inputs must be arrays');
  return {
    status:
      critical.length || missingRequired.length ? 'BLOCK' : unresolved.length ? 'REVIEW' : 'PASS',
    disposition: critical.length
      ? 'REJECT'
      : missingRequired.length
      ? 'HOLD'
      : unresolved.length
      ? 'REVIEW'
      : 'PASS',
    critical,
    missingRequired,
    unresolved,
    observations,
  };
}
module.exports = { summarize, gate };
