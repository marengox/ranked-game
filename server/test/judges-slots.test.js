import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKeys } from '../src/core/crypto.js';
import { updateSettings } from '../src/core/settings.js';
import { putSecret } from '../src/core/secrets.js';
import { createRunner } from '../src/judges/runner.js';
import { createRoleSlots } from '../src/judges/slots.js';
import { createProcessing, processingConcurrency } from '../src/engine/processing.js';
import { Store } from '../src/engine/store.js';
import { freshDb, SECRET } from './helpers.js';

const SCHEMA = {
  type: 'object',
  properties: { tier: { type: 'string', enum: ['none', 'small'] }, rationale: { type: 'string' } },
  required: ['tier', 'rationale'],
  additionalProperties: false,
};
const openaiOk = (out) => new Response(JSON.stringify({
  status: 'completed',
  output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(out) }] }],
  usage: { input_tokens: 10, output_tokens: 5 },
}), { status: 200, headers: { 'Content-Type': 'application/json' } });

test('processingConcurrency parses PROCESSING_CONCURRENCY and rejects invalid values', () => {
  assert.equal(processingConcurrency({}), 32);
  assert.equal(processingConcurrency({ PROCESSING_CONCURRENCY: '' }), 32);
  assert.equal(processingConcurrency({ PROCESSING_CONCURRENCY: '64' }), 64);
  assert.throws(() => processingConcurrency({ PROCESSING_CONCURRENCY: '0' }), /positive integer/);
  assert.throws(() => processingConcurrency({ PROCESSING_CONCURRENCY: '-4' }), /positive integer/);
  assert.throws(() => processingConcurrency({ PROCESSING_CONCURRENCY: 'abc' }), /positive integer/);
});

test('processing.drainJobs batch-claims queued burst up to concurrency cap and drains remainder', async () => {
  const db = await freshDb();
  const store = new Store(db);
  let running = 0, peak = 0;
  const started = [];
  const gates = [];
  const processing = createProcessing({
    store,
    concurrency: 10,
    handlers: {
      github: async (payload) => {
        running++;
        peak = Math.max(peak, running);
        started.push(payload.n);
        await new Promise((resolve) => gates.push(resolve));
        running--;
      },
    },
  });

  // Enqueue 25 PR webhooks concurrently
  await Promise.all(Array.from({ length: 25 }, (_, i) => processing.request(`github:acme/app#${i + 1}`, { n: i + 1 })));
  await processing.drainJobs();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(peak, 10);
  assert.equal(running, 10);

  while (gates.length) gates.shift()();
  await processing.wait();
  await processing.drainJobs();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(running, 10);
  while (gates.length) gates.shift()();
  await processing.wait();
  await processing.drainJobs();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(running, 5);
  while (gates.length) gates.shift()();
  await processing.wait();

  assert.equal(started.length, 25);
  assert.equal(peak, 10);
  processing.close();
  await db.close();
});

test('distributed AI role slots enforce global ai.<role>.concurrency across two independent runners (replicas)', async () => {
  const db = await freshDb();
  const keys = createKeys(SECRET);
  await putSecret(db, keys, 'ai.openai.apiKey', 'sk-test-key', null);
  await updateSettings(db, { 'ai.score.concurrency': 2 }, null);

  let active = 0, peak = 0;
  const fetch = async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 40));
    active--;
    return openaiOk({ tier: 'small', rationale: 'ok' });
  };

  // Two separate runner instances sharing one DB (simulating 2 horizontal app replicas)
  const replicaA = createRunner({ db, keys, fetch, slotPollMs: 10 });
  const replicaB = createRunner({ db, keys, fetch, slotPollMs: 10 });

  const results = await Promise.all([
    replicaA.complete({ role: 'score', prompt: 'a1', schema: SCHEMA }),
    replicaB.complete({ role: 'score', prompt: 'b1', schema: SCHEMA }),
    replicaA.complete({ role: 'score', prompt: 'a2', schema: SCHEMA }),
    replicaB.complete({ role: 'score', prompt: 'b2', schema: SCHEMA }),
    replicaA.complete({ role: 'score', prompt: 'a3', schema: SCHEMA }),
    replicaB.complete({ role: 'score', prompt: 'b3', schema: SCHEMA }),
  ]);

  assert.equal(results.length, 6);
  assert.equal(peak, 2, `expected global peak <= 2 across both replicas, got ${peak}`);
  const remaining = (await db.query('SELECT count(*)::int AS c FROM ai_role_leases')).rows[0].c;
  assert.equal(remaining, 0, 'all leases must be released on completion');
  await db.close();
});

test('distributed AI role slots reclaim expired leases left by a crashed replica', async () => {
  const db = await freshDb();
  await db.query(
    `INSERT INTO ai_role_leases (role, slot, owner, lease_until) VALUES ('gate', 1, 'dead-replica', now() - interval '5 minutes')`,
  );
  const slots = createRoleSlots({ db, roles: ['gate'], pollMs: 10 });
  const out = await slots.withSlot('gate', 1, async () => {
    const rows = (await db.query(`SELECT owner FROM ai_role_leases WHERE role = 'gate' AND slot = 1`)).rows;
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0].owner, 'dead-replica');
    return 'reclaimed';
  });
  assert.equal(out, 'reclaimed');
  const after = (await db.query(`SELECT count(*)::int AS c FROM ai_role_leases WHERE role = 'gate'`)).rows[0].c;
  assert.equal(after, 0);
  await db.close();
});
