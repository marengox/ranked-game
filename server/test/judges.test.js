// Judges: OpenAI and Anthropic providers through a fake fetch, the runner (settings, keys, retries, usage), and
// prompt templates (rendering, overrides, history).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { createKeys } from '../src/core/crypto.js';
import { updateSettings } from '../src/core/settings.js';
import { putSecret } from '../src/core/secrets.js';
import { createRunner, AiError } from '../src/judges/runner.js';
import * as openai from '../src/judges/providers/openai.js';
import * as anthropic from '../src/judges/providers/anthropic.js';
import { checkSchema } from '../src/judges/schema.js';
import { monthlyUsage } from '../src/judges/usage.js';
import { PROMPTS, VARIABLES, SAMPLE_VARS, renderPrompt, preparePrompt, saveOverride, resetOverride, getPrompt, checkTemplate } from '../src/judges/prompts.js';
import { freshDb, SECRET } from './helpers.js';

const SCHEMA = { type: 'object', properties: { tier: { type: 'string', enum: ['none', 'small'] }, rationale: { type: 'string' } }, required: ['tier', 'rationale'], additionalProperties: false };
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const openaiOk = (out, usage = { input_tokens: 100, output_tokens: 20 }) => json(200, { status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(out) }] }], usage });
const anthropicOk = (out, name = 'impact', usage = { input_tokens: 80, output_tokens: 10 }) => json(200, { stop_reason: 'tool_use', content: [{ type: 'text', text: 'ok' }, { type: 'tool_use', id: 't1', name, input: out }], usage });

// Answers with the queued responses in order and records every request.
function fakeFetch(...responses) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    const next = responses.shift();
    if (!next) throw new Error('unexpected call');
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next() : next;
  };
  return { fetch, calls };
}
const noSleep = async () => {};

async function setup({ provider = 'openai', key = 'sk-test-key' } = {}) {
  const db = await freshDb();
  const keys = createKeys(SECRET);
  if (key) await putSecret(db, keys, `ai.${provider}.apiKey`, key, null);
  if (provider !== 'openai') await updateSettings(db, { 'ai.score.provider': provider, 'ai.score.model': 'claude-sonnet-4-5', 'ai.gate.provider': provider, 'ai.gate.model': 'claude-haiku-4-5' }, null);
  return { db, keys };
}

test('schema checker', () => {
  assert.equal(checkSchema(SCHEMA, { tier: 'small', rationale: 'x' }), null);
  assert.match(checkSchema(SCHEMA, { tier: 'huge', rationale: 'x' }), /one of/);
  assert.match(checkSchema(SCHEMA, { tier: 'none' }), /rationale is missing/);
  assert.match(checkSchema(SCHEMA, { tier: 'none', rationale: 'x', extra: 1 }), /not allowed/);
  assert.match(checkSchema({ type: 'array', items: { type: 'integer' } }, [1, 2.5]), /\[1\] should be integer/);
});

test('openai: request shape, structured output, effort only on reasoning models', async () => {
  const { db, keys } = await setup();
  const f = fakeFetch(openaiOk({ tier: 'small', rationale: 'A medium change.' }));
  const runner = createRunner({ db, keys, fetch: f.fetch, sleep: noSleep });
  const r = await runner.run({ role: 'score', prompt: 'Score this.', schema: SCHEMA, schemaName: 'impact' });
  assert.deepEqual(r.output, { tier: 'small', rationale: 'A medium change.' });
  assert.equal(r.provider, 'openai');
  assert.equal(r.model, 'gpt-5');
  assert.deepEqual(r.usage, { inputTokens: 100, outputTokens: 20 });
  const call = f.calls[0];
  assert.equal(call.url, 'https://api.openai.com/v1/responses');
  assert.equal(call.headers.Authorization, 'Bearer sk-test-key');
  assert.deepEqual(call.body.text.format, { type: 'json_schema', name: 'impact', schema: SCHEMA, strict: true });
  assert.deepEqual(call.body.reasoning, { effort: 'medium' });
  assert.equal(call.body.input, 'Score this.');

  assert.equal(openai.buildRequest({ model: 'gpt-4.1', prompt: 'p', schema: SCHEMA, schemaName: 'x', effort: 'high' }).reasoning, undefined);
  assert.deepEqual(openai.buildRequest({ model: 'o4-mini', prompt: 'p', schema: SCHEMA, schemaName: 'x', effort: 'minimal' }).reasoning, { effort: 'low' });
  assert.equal(openai.isStrict({ type: 'object', properties: { a: { type: 'string' } } }), false);

  const usage = await monthlyUsage(db);
  assert.deepEqual(usage.totals, { calls: 1, errors: 0, inputTokens: 100, outputTokens: 20 });
  assert.equal(usage.rows[0].role, 'score');
  await db.close();
});

test('openai: retries 429 and 5xx with backoff, honours retry-after, then classifies errors', async () => {
  const { db, keys } = await setup();
  const waits = [];
  const sleep = async (ms) => { waits.push(ms); };
  let f = fakeFetch(json(429, { error: { code: 'rate_limit_exceeded' } }, { 'retry-after': '2' }), json(503, {}), new TypeError('fetch failed'), openaiOk({ tier: 'none', rationale: 'r' }));
  let runner = createRunner({ db, keys, fetch: f.fetch, sleep });
  assert.equal((await runner.complete({ role: 'gate', prompt: 'p', schema: SCHEMA })).tier, 'none');
  assert.deepEqual(waits, [2000, 2000, 4000]);

  const fail = async (response, code, transient) => {
    const g = fakeFetch(...[].concat(response));
    const r = createRunner({ db, keys, fetch: g.fetch, sleep: noSleep, retries: 2 });
    const error = await r.complete({ role: 'gate', prompt: 'p', schema: SCHEMA }).then(() => null, (e) => e);
    assert.ok(error instanceof AiError, `expected AiError, got ${error}`);
    assert.equal(error.code, code);
    assert.equal(error.transient, transient);
    return { error, calls: g.calls.length };
  };
  assert.equal((await fail(json(401, { error: { message: 'Incorrect API key provided: sk-test-key' } }), 'auth', true)).calls, 1);
  assert.equal((await fail(json(429, { error: { code: 'insufficient_quota' } }), 'quota', true)).calls, 1);
  assert.equal((await fail([json(500, {}), json(500, {}), json(502, {})], 'unavailable', true)).calls, 3);
  assert.equal((await fail([json(429, {}), json(429, {}), json(429, {})], 'rate_limit', true)).calls, 3);
  const bad = await fail(json(400, { error: { code: 'model_not_found', param: 'model', message: 'secret evidence here' } }), 'bad_request', false);
  assert.match(bad.error.message, /model_not_found, param model/);
  assert.ok(!bad.error.message.includes('secret evidence'));
  assert.ok(!(await fail(json(401, { error: { message: 'key sk-test-key' } }), 'auth', true)).error.message.includes('sk-test'));

  // A refusal and a truncated answer.
  await fail(json(200, { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] }), 'refused', false);
  // Invalid output is retried once, then reported.
  const notJson = () => json(200, { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{oops' }] }] });
  assert.equal((await fail([notJson(), notJson()], 'invalid_output', false)).calls, 2);
  const wrong = () => openaiOk({ tier: 'huge', rationale: 'r' });
  assert.match((await fail([wrong(), wrong()], 'invalid_output', false)).error.message, /tier should be one of/);
  f = fakeFetch(wrong(), openaiOk({ tier: 'none', rationale: 'second try' }));
  runner = createRunner({ db, keys, fetch: f.fetch, sleep: noSleep });
  assert.equal((await runner.complete({ role: 'gate', prompt: 'p', schema: SCHEMA })).rationale, 'second try');
  const cut = () => json(200, { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] });
  await fail([cut(), cut()], 'invalid_output', false);

  const usage = await monthlyUsage(db);
  assert.ok(usage.totals.errors >= 8);
  const { rows } = await db.query("SELECT DISTINCT error FROM ai_usage WHERE NOT ok ORDER BY error");
  assert.deepEqual(rows.map((r) => r.error), ['auth', 'bad_request', 'invalid_output', 'quota', 'rate_limit', 'refused', 'unavailable']);
  await db.close();
});

test('openai: a timeout becomes unavailable', async () => {
  const { db, keys } = await setup();
  const fetch = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  const runner = createRunner({ db, keys, fetch, sleep: noSleep, retries: 1, timeoutMs: 20 });
  await assert.rejects(runner.complete({ role: 'gate', prompt: 'p', schema: SCHEMA }), (e) => e.code === 'unavailable' && /no answer within/.test(e.message));
  await db.close();
});

test('anthropic: forced tool for low effort, thinking for medium and high, fallback when no tool call', async () => {
  const { db, keys } = await setup({ provider: 'anthropic', key: 'sk-ant-test' });
  let f = fakeFetch(anthropicOk({ tier: 'small', rationale: 'ok' }, 'impact'));
  let runner = createRunner({ db, keys, fetch: f.fetch, sleep: noSleep });
  const r = await runner.run({ role: 'gate', prompt: 'Gate this.', schema: SCHEMA, schemaName: 'impact' });
  assert.deepEqual(r.output, { tier: 'small', rationale: 'ok' });
  assert.equal(r.provider, 'anthropic');
  assert.equal(r.model, 'claude-haiku-4-5');
  let call = f.calls[0];
  assert.equal(call.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(call.headers['x-api-key'], 'sk-ant-test');
  assert.equal(call.headers['anthropic-version'], '2023-06-01');
  assert.deepEqual(call.body.tool_choice, { type: 'tool', name: 'impact' });
  assert.deepEqual(call.body.tools[0].input_schema, SCHEMA);
  assert.equal(call.body.thinking, undefined);

  // Score runs at medium effort: thinking on, tool offered; the model forgets the tool, a forced call follows.
  f = fakeFetch(json(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'small' }], usage: { input_tokens: 50, output_tokens: 5 } }), anthropicOk({ tier: 'small', rationale: 'forced' }, 'impact'));
  runner = createRunner({ db, keys, fetch: f.fetch, sleep: noSleep });
  const s = await runner.run({ role: 'score', prompt: 'Score.', schema: SCHEMA, schemaName: 'impact' });
  assert.equal(s.output.rationale, 'forced');
  assert.deepEqual(s.usage, { inputTokens: 130, outputTokens: 15 });
  assert.deepEqual(f.calls[0].body.thinking, { type: 'enabled', budget_tokens: anthropic.THINKING_BUDGET.medium });
  assert.deepEqual(f.calls[0].body.tool_choice, { type: 'auto' });
  assert.match(f.calls[0].body.messages[0].content, /calling the impact tool/);
  assert.deepEqual(f.calls[1].body.tool_choice, { type: 'tool', name: 'impact' });
  assert.ok(f.calls[0].body.max_tokens > anthropic.THINKING_BUDGET.medium);

  assert.equal(anthropic.buildRequest({ model: 'claude-3-5-haiku-latest', prompt: 'p', schema: SCHEMA, schemaName: 'a b', effort: 'high' }).thinking, undefined);
  assert.equal(anthropic.toolName('a b.c'), 'a_b_c');
  await db.close();
});

test('anthropic: errors, overload retries and refusals', async () => {
  const { db, keys } = await setup({ provider: 'anthropic', key: 'sk-ant-test' });
  const run = (fetch, retries = 2) => createRunner({ db, keys, fetch, sleep: noSleep, retries }).complete({ role: 'gate', prompt: 'p', schema: SCHEMA, schemaName: 'impact' });
  let f = fakeFetch(json(529, { error: { type: 'overloaded_error' } }), json(500, {}), anthropicOk({ tier: 'none', rationale: 'r' }, 'impact'));
  assert.equal((await run(f.fetch)).tier, 'none');
  assert.equal(f.calls.length, 3);
  const code = async (...resp) => (await run(fakeFetch(...resp).fetch, 0).then(() => null, (e) => e)).code;
  assert.equal(await code(json(401, { error: { type: 'authentication_error' } })), 'auth');
  assert.equal(await code(json(429, { error: { type: 'rate_limit_error' } })), 'rate_limit');
  assert.equal(await code(json(400, { error: { type: 'invalid_request_error', message: 'Your credit balance is too low' } })), 'quota');
  assert.equal(await code(json(404, { error: { type: 'not_found_error', message: 'model: x' } })), 'bad_request');
  assert.equal(await code(json(200, { stop_reason: 'refusal', content: [] })), 'refused');
  const cut = () => json(200, { stop_reason: 'max_tokens', content: [{ type: 'text', text: '...' }] });
  assert.equal(await code(cut(), cut()), 'invalid_output', 'retried once, then reported');
  await db.close();
});

test('runner: no key, settings changes apply at once, availability, concurrency', async () => {
  const db = await freshDb();
  const keys = createKeys(SECRET);
  const f = fakeFetch();
  const runner = createRunner({ db, keys, fetch: f.fetch, sleep: noSleep });
  assert.deepEqual(await runner.available(), { gate: false, score: false, judge: false });
  await assert.rejects(runner.complete({ role: 'judge', prompt: 'p', schema: SCHEMA }), (e) => e.code === 'not_configured' && e.transient);
  await assert.rejects(runner.complete({ role: 'nope', prompt: 'p', schema: SCHEMA }), TypeError);
  assert.equal(f.calls.length, 0);

  await putSecret(db, keys, 'ai.anthropic.apiKey', 'sk-ant', null);
  await updateSettings(db, { 'ai.judge.provider': 'anthropic', 'ai.judge.model': 'claude-opus-4-1', 'ai.judge.concurrency': 1 }, null);
  assert.deepEqual(await runner.available(), { gate: false, score: false, judge: true });
  const cfg = await runner.settings();
  assert.equal(cfg.judge.model, 'claude-opus-4-1');
  assert.equal(cfg.gate.threshold, 0.5);

  // Concurrency 1: the second call waits for the first.
  let active = 0;
  let peak = 0;
  const slow = async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 15));
    active--;
    return anthropicOk({ tier: 'none', rationale: 'r' }, 'answer');
  };
  const g = fakeFetch(slow, slow, slow);
  const limited = createRunner({ db, keys, fetch: g.fetch, sleep: noSleep });
  await Promise.all([1, 2, 3].map(() => limited.complete({ role: 'judge', prompt: 'p', schema: SCHEMA, effort: 'low' })));
  assert.equal(peak, 1);
  assert.equal(g.calls[0].body.model, 'claude-opus-4-1');

  // A key stored under another APP_SECRET cannot be read.
  const other = createRunner({ db, keys: createKeys('another-secret-0123456789abcdef0123456789'), fetch: f.fetch });
  await assert.rejects(other.complete({ role: 'judge', prompt: 'p', schema: SCHEMA }), /cannot be decrypted/);
  await db.close();
});

test('prompts: every default renders with no leftover placeholders', async () => {
  const db = await freshDb();
  const files = readdirSync(new URL('../prompts/', import.meta.url)).map((f) => f.replace(/\.md$/, '')).sort();
  assert.deepEqual(files, Object.keys(PROMPTS).sort());
  await updateSettings(db, { 'company.name': 'Northwind Labs', 'company.description': 'Northwind Labs builds weather sensors for farms.', 'access.allowedDomains': ['northwind.example'] }, null);
  for (const name of files) {
    const text = await renderPrompt(db, name, { ...SAMPLE_VARS, context: 'Brief: farms are our customers.' });
    assert.ok(text.length > 100, name);
    assert.ok(!/{{|}}/.test(text), `${name} has a leftover placeholder`);
    assert.equal(checkTemplate(name, (await getPrompt(db, name)).default), null, name);
  }
  const gate = await renderPrompt(db, 'relevance-gate', { players: ['Ada', 'Ben'], context: 'Brief: farms are our customers.' });
  assert.match(gate, /^About Northwind Labs/);
  assert.match(gate, /Northwind Labs builds weather sensors/);
  assert.match(gate, /northwind\.example/);
  assert.match(gate, /The team: Ada, Ben\./);
  assert.match(gate, /Brief: farms are our customers\./);
  assert.match(gate, /Evaluate relevance to Northwind Labs\./);
  const scorer = await renderPrompt(db, 'impact-scorer', { tiers: SAMPLE_VARS.tiers });
  assert.match(scorer, /Scale: \[\{"id":"none"/);
  const goal = await renderPrompt(db, 'goal-judge', { metrics: '- revenue: payments', currency: 'euros' });
  assert.match(goal, /- revenue: payments/);
  assert.match(goal, /in euros for money/);
  for (const v of Object.keys(VARIABLES)) assert.ok(typeof VARIABLES[v] === 'string');
  await db.close();
});

test('prompts: overrides with history, reset, versions, validation, included overrides', async () => {
  const db = await freshDb();
  await db.query("INSERT INTO users (email, role) VALUES ('ada@northwind.example', 'admin')");
  const actor = { id: 1, email: 'ada@northwind.example' };
  const before = await preparePrompt(db, 'relevance-gate');
  assert.equal(before.source, 'default');
  assert.match(before.version, /^[0-9a-f]{12}$/);

  await saveOverride(db, 'impact-scorer', 'Score for {{company.name}}. Scale: {{tiers}}', actor);
  let p = await preparePrompt(db, 'impact-scorer', { company: { name: 'Northwind Labs' }, tiers: 'none, small' });
  assert.deepEqual([p.text, p.source], ['Score for Northwind Labs. Scale: none, small', 'override']);
  await saveOverride(db, 'impact-scorer', 'v2 {{tiers}}', actor);
  let info = await getPrompt(db, 'impact-scorer');
  assert.equal(info.override.version, 2);
  assert.deepEqual(info.history.map((h) => h.version), [2, 1]);
  assert.equal(info.history[0].changedBy, 'ada@northwind.example');

  await resetOverride(db, 'impact-scorer', actor);
  info = await getPrompt(db, 'impact-scorer');
  assert.equal(info.override, null);
  assert.deepEqual(info.history.map((h) => [h.version, h.reset]), [[3, true], [2, false], [1, false]]);
  assert.equal((await preparePrompt(db, 'impact-scorer')).source, 'default');
  await saveOverride(db, 'impact-scorer', 'v4', actor);
  assert.equal((await getPrompt(db, 'impact-scorer')).override.version, 4);

  // Overriding an included template changes the including prompt and its version.
  await saveOverride(db, 'company-context', 'We are {{company.name}}.', actor);
  const after = await preparePrompt(db, 'relevance-gate', { company: { name: 'Northwind Labs' } });
  assert.match(after.text, /^We are Northwind Labs\.\nEvaluate relevance/);
  assert.notEqual(after.version, before.version);

  await assert.rejects(saveOverride(db, 'pr-judge', 'Hi {{nope}}', actor), /unknown variable/);
  await assert.rejects(saveOverride(db, 'pr-judge', '{{> pr-judge}}', actor), /itself/);
  await assert.rejects(saveOverride(db, 'pr-judge', '   ', actor), /non-empty/);
  await assert.rejects(saveOverride(db, 'nope', 'x', actor), /not a prompt/);
  const { rows } = await db.query("SELECT action, target FROM audit_log WHERE action LIKE 'prompt.%' ORDER BY id");
  assert.deepEqual(rows.map((r) => r.action), ['prompt.update', 'prompt.update', 'prompt.reset', 'prompt.update', 'prompt.update']);
  await db.close();
});

test('tool loops: OpenAI function calls and Anthropic tool_use run lookups, then answer', async () => {
  const { complete: openai } = await import('../src/judges/providers/openai.js');
  const { complete: anthropic } = await import('../src/judges/providers/anthropic.js');
  const schema = { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false };
  const tools = [{ name: 'gbrain_search', description: 'Search memory', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } }];
  const asked = [];
  const onToolCall = async (name, args) => { asked.push([name, args.query]); return `About ${args.query}`; };
  const reply = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

  const sent = [];
  let n = 0;
  const oFetch = async (url, init) => {
    const body = JSON.parse(init.body); sent.push(body); n += 1;
    if (n === 1) return reply({ status: 'completed', usage: { input_tokens: 10, output_tokens: 2 }, output: [{ type: 'function_call', call_id: 'c1', name: 'gbrain_search', arguments: '{"query":"Luc Boudreau"}' }] });
    return reply({ status: 'completed', usage: { input_tokens: 20, output_tokens: 3 }, output: [{ type: 'message', content: [{ type: 'output_text', text: '{"ok":true}' }] }] });
  };
  const o = await openai({ apiKey: 'k', model: 'gpt-x', prompt: 'Judge this', schema, schemaName: 'answer', fetch: oFetch, retries: 0, tools, onToolCall });
  assert.deepEqual(o.output, { ok: true });
  assert.deepEqual(o.usage, { inputTokens: 30, outputTokens: 5 });
  assert.equal(sent[0].tools[0].type, 'function');
  assert.deepEqual(sent[1].input.at(-1), { type: 'function_call_output', call_id: 'c1', output: 'About Luc Boudreau' });

  // Calls past the budget get no lookup and the model must answer.
  n = 0; sent.length = 0;
  const greedy = async (url, init) => {
    const body = JSON.parse(init.body); sent.push(body); n += 1;
    if (body.tool_choice === 'none') return reply({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{"ok":false}' }] }] });
    return reply({ status: 'completed', output: [{ type: 'function_call', call_id: `c${n}`, name: 'gbrain_search', arguments: `{"query":"q${n}"}` }] });
  };
  asked.length = 0;
  const g = await openai({ apiKey: 'k', model: 'gpt-x', prompt: 'p', schema, schemaName: 'answer', fetch: greedy, retries: 0, tools, onToolCall, maxToolCalls: 2 });
  assert.deepEqual(g.output, { ok: false });
  assert.equal(asked.length, 2);

  asked.length = 0; n = 0; sent.length = 0;
  const aFetch = async (url, init) => {
    const body = JSON.parse(init.body); sent.push(body); n += 1;
    if (n === 1) return reply({ stop_reason: 'tool_use', usage: { input_tokens: 5, output_tokens: 1 }, content: [{ type: 'tool_use', id: 't1', name: 'gbrain_search', input: { query: 'Yu Asano' } }] });
    return reply({ stop_reason: 'tool_use', usage: { input_tokens: 7, output_tokens: 1 }, content: [{ type: 'tool_use', id: 't2', name: 'answer', input: { ok: true } }] });
  };
  const a = await anthropic({ apiKey: 'k', model: 'claude-x', prompt: 'Judge this', schema, schemaName: 'answer', effort: 'low', fetch: aFetch, retries: 0, tools, onToolCall });
  assert.deepEqual(a.output, { ok: true });
  assert.deepEqual(asked, [['gbrain_search', 'Yu Asano']]);
  assert.deepEqual(sent[0].tool_choice, { type: 'any' });
  assert.deepEqual(sent[1].messages.at(-1).content[0], { type: 'tool_result', tool_use_id: 't1', content: 'About Yu Asano' });
});
