// The judge runner: one structured call to the provider and model the admin chose for a role.
//
//   const runner = createRunner({ db, keys, fetch, log });
//   const out = await runner.complete({ role: 'score', prompt, schema, schemaName: 'impact' });
//
// Settings and keys are read on every call, so admin changes apply at once. Each role has its own concurrency limit.
// Output is checked against the schema; one invalid answer is retried once. Every call is recorded in ai_usage.
import { readSettings } from '../core/settings.js';
import { revealSecret } from '../core/secrets.js';
import { AiError, aiError } from './errors.js';
import { checkSchema } from './schema.js';
import { recordUsage } from './usage.js';
import { ROLES, PROVIDER_INFO, apiKeySecret, roleConfig } from './settings.js';
import * as openai from './providers/openai.js';
import * as anthropic from './providers/anthropic.js';

export { AiError } from './errors.js';
export const PROVIDERS = { openai, anthropic };

// A counting semaphore whose limit can change between calls.
function createLimiter() {
  let active = 0;
  const waiting = [];
  const next = (max) => {
    while (active < max && waiting.length) {
      active++;
      waiting.shift()();
    }
  };
  return async (max, fn) => {
    await new Promise((resolve) => {
      waiting.push(resolve);
      next(max);
    });
    try {
      return await fn();
    } finally {
      active--;
      next(max);
    }
  };
}

const TEST_SCHEMA = { type: 'object', properties: { ok: { type: 'boolean' }, word: { type: 'string' } }, required: ['ok', 'word'], additionalProperties: false };
const TEST_PROMPT = 'This is a connection test. Answer with ok set to true and word set to "ready".';

export function createRunner({ db, keys, fetch = globalThis.fetch, log = () => {}, sleep, retries = 3, timeoutMs = 120_000 }) {
  const limiters = Object.fromEntries([...ROLES, 'test'].map((r) => [r, createLimiter()]));

  async function apiKey(provider) {
    let key;
    try {
      key = await revealSecret(db, keys, apiKeySecret(provider));
    } catch {
      throw aiError.notConfigured(`The stored ${PROVIDER_INFO[provider].label} API key cannot be decrypted (was APP_SECRET changed?). Set it again in Admin > AI.`);
    }
    if (!key) throw aiError.notConfigured(`No ${PROVIDER_INFO[provider].label} API key. Add one in Admin > AI.`);
    return key;
  }

  // One call with explicit provider and model, recorded under role.
  async function call({ role, provider, model, effort, prompt, schema, schemaName = 'answer', baseUrl }) {
    const impl = PROVIDERS[provider];
    if (!impl) throw aiError.notConfigured(`Unknown AI provider ${provider}`);
    const started = Date.now();
    const usage = { inputTokens: 0, outputTokens: 0 };
    const add = (u) => {
      usage.inputTokens += u?.inputTokens ?? 0;
      usage.outputTokens += u?.outputTokens ?? 0;
    };
    try {
      const key = await apiKey(provider);
      let output;
      for (let attempt = 0; ; attempt++) {
        try {
          const result = await impl.complete({ apiKey: key, baseUrl, model, prompt, schema, schemaName, effort, fetch, sleep, retries, timeoutMs });
          add(result.usage);
          const problem = checkSchema(schema, result.output);
          if (problem) throw aiError.invalidOutput(impl.label, problem);
          output = result.output;
          break;
        } catch (error) {
          add(error.usage);
          delete error.usage;
          if (error instanceof AiError && error.code === 'invalid_output' && attempt === 0) continue;
          throw error;
        }
      }
      const latencyMs = Date.now() - started;
      await recordUsage(db, { provider, model, role, ...usage, latencyMs, ok: true });
      log('ai_call', { role, provider, model, latency_ms: latencyMs, input_tokens: usage.inputTokens, output_tokens: usage.outputTokens });
      return { output, provider, model, effort, usage, latencyMs };
    } catch (error) {
      const latencyMs = Date.now() - started;
      const code = error instanceof AiError ? error.code : 'error';
      if (code !== 'not_configured') await recordUsage(db, { provider, model, role, ...usage, latencyMs, ok: false, error: code }).catch(() => {});
      log('ai_call_failed', { role, provider, model, latency_ms: latencyMs, code, error: error.message });
      throw error;
    }
  }

  async function settings() {
    const values = await readSettings(db);
    return Object.fromEntries(ROLES.map((role) => [role, roleConfig(values, role)]));
  }

  async function run({ role, prompt, schema, schemaName = 'answer', effort = null }) {
    if (!ROLES.includes(role)) throw new TypeError(`role must be one of ${ROLES.join(', ')}`);
    if (typeof prompt !== 'string' || !prompt) throw new TypeError('prompt must be a non-empty string');
    if (!schema || typeof schema !== 'object') throw new TypeError('schema must be a JSON Schema object');
    const values = await readSettings(db);
    const cfg = roleConfig(values, role);
    return limiters[role](cfg.concurrency, () => call({
      role, provider: cfg.provider, model: cfg.model, effort: effort ?? cfg.effort, prompt, schema, schemaName,
      baseUrl: values[`ai.${cfg.provider}.baseUrl`],
    }));
  }

  return {
    run,
    complete: async (args) => (await run(args)).output,
    settings,
    async available() {
      const { rows } = await db.query('SELECT name FROM secrets WHERE name = ANY($1)', [Object.keys(PROVIDERS).map(apiKeySecret)]);
      const set = new Set(rows.map((r) => r.name));
      const cfg = await settings();
      return Object.fromEntries(ROLES.map((role) => [role, set.has(apiKeySecret(cfg[role].provider))]));
    },
    // A tiny structured call to check a key and model. Resolves { ok, model, latencyMs } or { ok: false, error }.
    async test(provider, model = null) {
      if (!PROVIDERS[provider]) throw aiError.notConfigured(`Unknown AI provider ${provider}`);
      const values = await readSettings(db);
      const chosen = model || ROLES.map((r) => roleConfig(values, r)).find((c) => c.provider === provider)?.model || PROVIDER_INFO[provider].models.gate;
      try {
        const r = await limiters.test(1, () => call({ role: 'test', provider, model: chosen, effort: 'minimal', prompt: TEST_PROMPT, schema: TEST_SCHEMA, schemaName: 'connection_test', baseUrl: values[`ai.${provider}.baseUrl`] }));
        return { ok: r.output.ok === true, model: chosen, latencyMs: r.latencyMs, usage: r.usage };
      } catch (error) {
        if (!(error instanceof AiError)) throw error;
        return { ok: false, model: chosen, error: { code: error.code, message: error.message } };
      }
    },
  };
}
