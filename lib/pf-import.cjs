const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');

function importResults({ config, files, providerFailures }) {
  if (
    !config ||
    !Array.isArray(config.tests) ||
    !Array.isArray(config.providers) ||
    !Array.isArray(files)
  )
    throw new Error('Invalid import configuration');
  const providers = new Set(config.providers.map((p) => p.id));
  if (providers.size !== 1 || ![...providers][0]) throw new Error('Expected exactly one provider');
  const tests = new Map();
  for (const t of config.tests) {
    if (
      !t.description ||
      tests.has(t.description) ||
      typeof t.vars?.request !== 'string' ||
      !Array.isArray(t.assert)
    )
      throw new Error('Invalid or duplicate test description');
    tests.set(t.description, t);
  }
  const found = new Map();
  for (const file of files) {
    if (!path.isAbsolute(file)) throw new Error('Result path must be absolute');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(data.results?.results)) throw new Error(`Invalid results: ${file}`);
    for (const [index, r] of data.results.results.entries()) {
      const id = r.testCase?.description,
        t = tests.get(id);
      if (!t || found.has(id)) throw new Error(`Unknown or duplicate result: ${id}`);
      if (
        r.testCase.vars?.request !== t.vars.request ||
        (r.vars && r.vars.request !== t.vars.request) ||
        (r.prompt?.raw != null && r.prompt.raw !== t.vars.request)
      )
        throw new Error(`Request mismatch: ${id}`);
      if (!isDeepStrictEqual(r.testCase.assert ?? [], t.assert))
        throw new Error(`Assertion mismatch: ${id}`);
      if (!providers.has(r.provider?.id)) throw new Error(`Provider mismatch: ${id}`);
      const response = r.response;
      if (Array.isArray(providerFailures) && r.failureReason === 2 && !response?.output) {
        providerFailures.push({id,file,index,error:r.error||response?.error,ms:r.latencyMs,usage:response?.tokenUsage??null});
        found.set(id,null);
        continue;
      }
      if (
        r.failureReason === 2 ||
        !response ||
        response.error ||
        typeof response.output !== 'string' ||
        !response.output.trim()
      )
        throw new Error(`Provider error or missing answer: ${id}`);
      if (
        typeof r.success !== 'boolean' ||
        (r.failureReason != null && r.failureReason !== (r.success ? 0 : 1)) ||
        (!t.assert.length && !r.success) ||
        (r.error && (r.failureReason !== 1 || r.error !== r.gradingResult?.reason))
      )
        throw new Error(`Inconsistent result or provider error: ${id}`);
      const checks = r.gradingResult?.componentResults;
      if (
        t.assert.length &&
        (!Array.isArray(checks) ||
          checks.length !== t.assert.length ||
          checks.some(
            (c, i) => !isDeepStrictEqual(c.assertion, t.assert[i]) || typeof c.pass !== 'boolean'
          ) ||
          typeof r.success !== 'boolean' ||
          r.success !== checks.every((c) => c.pass))
      )
        throw new Error(`Invalid grading: ${id}`);
      if (
        t.assert.length &&
        ((typeof r.gradingResult.pass === 'boolean' && r.gradingResult.pass !== r.success) ||
          (r.score != null && r.gradingResult.score != null && r.score !== r.gradingResult.score) ||
          (r.score === 1 && !r.success) ||
          (r.score === 0 && r.success))
      )
        throw new Error(`Contradictory grading: ${id}`);
      let raw = response.raw;
      if (typeof raw === 'string') {
        try {
          raw = JSON.parse(raw);
        } catch {
          throw new Error(`Invalid raw response: ${id}`);
        }
      }
      if (raw?.finalResponse != null && raw.finalResponse !== response.output)
        throw new Error(`Conflicting answer: ${id}`);
      const items = raw?.items ?? [];
      const commandEvidence = items
        .filter((x) => x.type === 'command_execution' && typeof x.command === 'string')
        .map((x) => ({
          command: x.command,
          exitCode: x.exit_code ?? x.exitCode ?? null,
          skillContent:
            typeof x.aggregated_output === 'string' &&
            /SKILL\.md/i.test(x.command) &&
            (x.exit_code ?? x.exitCode) === 0 &&
            /^(?:name:\s*\S+|#\s+\S+)/m.test(x.aggregated_output),
        }));
      const commands = items
        .filter((x) => x.type === 'command_execution' && typeof x.command === 'string')
        .map((x) => x.command);
      const usage = response.tokenUsage ?? {};
      found.set(id, {
        description: id,
        answer: response.output,
        auto: t.assert.length ? r.success : null,
        ms: r.latencyMs ?? null,
        input: usage.prompt ?? null,
        output: usage.completion ?? null,
        cached: usage.cached ?? null,
        commands,
        commandEvidence,
        skillCalls: (response.metadata?.skillCalls ?? [])
          .map((x) => x.name)
          .filter((x) => typeof x === 'string'),
        fileChanges: items.filter((x) => x.type === 'file_change').length,
        estimatedCost: response.cost ?? null,
        spans: data.traces?.find((x) => x.traceId === r.traceId)?.spans?.length ?? null,
        sessionId: response.sessionId ?? r.metadata?.sessionId ?? null,
        traceId: r.traceId ?? null,
        assertions: checks ?? [],
        source: { file, index },
      });
    }
  }
  if (found.size !== tests.size) throw new Error('Missing results');
  return config.tests.map((t) => found.get(t.description)).filter(Boolean);
}
module.exports = { importResults };
