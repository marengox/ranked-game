// Admin AI and prompt routes over HTTP: admin-only, audited, keys never returned, provider test, usage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueSetupToken } from '../src/core/setup.js';
import { startApp } from './helpers.js';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('admin configures AI keys, models and prompts', async (t) => {
  const outbound = [];
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    outbound.push({ url: String(url), headers: init.headers, body });
    if (String(url).includes('anthropic')) {
      return init.headers['x-api-key'] === 'sk-ant-good'
        ? json(200, { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: body.tool_choice.name, input: { ok: true, word: 'ready' } }], usage: { input_tokens: 30, output_tokens: 8 } })
        : json(401, { error: { type: 'authentication_error' } });
    }
    return json(200, { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{"ok":true,"word":"ready"}' }] }], usage: { input_tokens: 25, output_tokens: 6 } });
  };
  const app = await startApp({ env: { RANKED_DEV_LOGIN: '1' }, fetch });
  t.after(() => app.close());
  const admin = app.client();
  const member = app.client();
  const anon = app.client();
  assert.equal((await admin.post('/api/auth/dev', { email: 'ada@northwind.example', name: 'Ada', setup: await issueSetupToken(app.db) })).status, 200);
  assert.equal((await admin.post('/api/admin/invites', { email: 'ben@northwind.example', role: 'member' })).status, 200);
  assert.equal((await member.post('/api/auth/dev', { email: 'ben@northwind.example' })).status, 200);

  // Admin only.
  for (const [method, path] of [['GET', '/api/admin/ai'], ['PATCH', '/api/admin/ai'], ['POST', '/api/admin/ai/test/openai'], ['GET', '/api/admin/prompts'], ['PUT', '/api/admin/prompts/pr-judge']]) {
    assert.equal((await member.request(method, path, { body: method === 'GET' ? undefined : {} })).status, 403, `${method} ${path}`);
    assert.equal((await anon.request(method, path, { body: method === 'GET' ? undefined : {} })).status, 401, `${method} ${path}`);
  }

  let r = await admin.get('/api/admin/ai');
  assert.equal(r.status, 200);
  assert.equal(r.data.values['ai.gate.provider'], 'openai');
  assert.deepEqual(r.data.secrets.map((s) => [s.name, s.set]), [['ai.openai.apiKey', false], ['ai.anthropic.apiKey', false]]);
  assert.deepEqual(r.data.roles.map((x) => x.id), ['gate', 'score', 'judge']);
  assert.deepEqual(r.data.usage.totals, { calls: 0, errors: 0, inputTokens: 0, outputTokens: 0 });

  // Testing without a key says so.
  r = await admin.post('/api/admin/ai/test/openai', {});
  assert.deepEqual([r.data.ok, r.data.error.code], [false, 'not_configured']);
  assert.equal((await admin.post('/api/admin/ai/test/nope', {})).status, 404);

  // Keys: set, test, never returned.
  assert.equal((await admin.put('/api/admin/secrets/ai.openai.apiKey', { value: 'sk-openai-secret-value' })).status, 200);
  assert.equal((await admin.put('/api/admin/secrets/ai.anthropic.apiKey', { value: 'sk-ant-wrong' })).status, 200);
  r = await admin.post('/api/admin/ai/test/openai', {});
  assert.equal(r.data.ok, true);
  assert.equal(r.data.model, 'gpt-5-mini');
  assert.equal(outbound.at(-1).headers.Authorization, 'Bearer sk-openai-secret-value');
  r = await admin.post('/api/admin/ai/test/anthropic', { model: 'claude-haiku-4-5' });
  assert.deepEqual([r.data.ok, r.data.error.code], [false, 'auth']);
  assert.ok(!JSON.stringify(r.data).includes('sk-ant'));
  assert.equal((await admin.put('/api/admin/secrets/ai.anthropic.apiKey', { value: 'sk-ant-good' })).status, 200);
  assert.equal((await admin.post('/api/admin/ai/test/anthropic', { model: 'claude-haiku-4-5' })).data.ok, true);

  // Role mapping; only AI keys accepted; validation names the field.
  r = await admin.patch('/api/admin/ai', { values: { 'ai.score.provider': 'anthropic', 'ai.score.model': 'claude-sonnet-4-5', 'ai.gate.threshold': 0.6 } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.changed.sort(), ['ai.gate.threshold', 'ai.score.model', 'ai.score.provider']);
  assert.equal((await admin.patch('/api/admin/ai', { values: { 'company.name': 'X' } })).status, 400);
  r = await admin.patch('/api/admin/ai', { values: { 'ai.gate.threshold': 2, 'ai.judge.provider': 'other' } });
  assert.equal(r.status, 400);
  assert.ok(r.data.error.fields['ai.gate.threshold'] && r.data.error.fields['ai.judge.provider']);

  r = await admin.get('/api/admin/ai');
  const all = JSON.stringify(r.data) + JSON.stringify((await admin.get('/api/admin/settings')).data);
  assert.ok(!all.includes('sk-openai-secret-value') && !all.includes('sk-ant-good'));
  assert.equal(r.data.secrets.every((s) => s.set), true);
  assert.equal(r.data.usage.totals.calls, 3, 'tests are recorded; a missing key is not a call');
  assert.equal(r.data.usage.totals.errors, 1);
  assert.equal((await admin.get('/api/admin/ai/usage?month=2020-13')).status, 400);
  assert.equal((await admin.get('/api/admin/ai/usage?month=2020-01')).data.totals.calls, 0);

  // Remove a key.
  r = await admin.del('/api/admin/secrets/ai.anthropic.apiKey');
  assert.equal(r.data.secrets.find((s) => s.name === 'ai.anthropic.apiKey').set, false);

  // Prompts: list, view, override, preview, reset.
  await admin.patch('/api/admin/settings', { values: { 'company.name': 'Northwind Labs', 'company.description': 'Weather sensors for farms.' } });
  r = await admin.get('/api/admin/prompts');
  assert.equal(r.data.prompts.length, 10);
  assert.equal(r.data.prompts.every((p) => !p.overridden), true);
  r = await admin.get('/api/admin/prompts/pr-judge');
  assert.match(r.data.default, /{{company.name}}/);
  assert.equal(r.data.override, null);
  assert.equal((await admin.get('/api/admin/prompts/nope')).status, 404);
  r = await admin.post('/api/admin/prompts/pr-judge/preview', {});
  assert.match(r.data.text, /Northwind Labs's team leaderboard/);
  r = await admin.post('/api/admin/prompts/pr-judge/preview', { body: 'Draft for {{company.name}}: {{company.description}}' });
  assert.equal(r.data.text, 'Draft for Northwind Labs: Weather sensors for farms.');
  assert.equal((await admin.post('/api/admin/prompts/pr-judge/preview', { body: '{{secret}}' })).status, 400);
  r = await admin.put('/api/admin/prompts/pr-judge', { body: 'Size PRs for {{company.name}}.' });
  assert.equal(r.status, 200);
  assert.equal(r.data.override.version, 1);
  assert.equal((await admin.put('/api/admin/prompts/pr-judge', { body: '{{nope}}' })).status, 400);
  assert.equal((await admin.get('/api/admin/prompts')).data.prompts.find((p) => p.name === 'pr-judge').overridden, true);
  r = await admin.del('/api/admin/prompts/pr-judge');
  assert.equal(r.data.override, null);
  assert.equal(r.data.history.length, 2);

  // Audited, without secret values.
  const audit = (await admin.get('/api/admin/audit?limit=200')).data.entries;
  const actions = audit.map((e) => e.action);
  for (const a of ['secret.set', 'secret.delete', 'settings.update', 'ai.test', 'prompt.update', 'prompt.reset']) assert.ok(actions.includes(a), a);
  assert.ok(!JSON.stringify(audit).includes('sk-'));
});
