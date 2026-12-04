// The engine's evaluator with the judge context: the rendered gate and scorer prompts carry the company context, and
// judging still works with every source off.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, SECRET } from './helpers.js';
import { createKeys } from '../src/core/crypto.js';
import { updateSettings } from '../src/core/settings.js';
import { preparePrompt } from '../src/judges/prompts.js';
import { createEvaluator } from '../src/engine/relevance.js';
import { judgeContext } from '../src/context/index.js';
import { updateSource, singletonId, createCustomer, listSources } from '../src/context/store.js';

const keys = createKeys(SECRET);
const actor = { id: null, email: 'ada@northwind.example' };
const opened = [];
after(() => Promise.all(opened.map((db) => db.close())));

// A fake runner that records every prompt it is sent.
function capturingRunner() {
  const calls = [];
  return {
    calls,
    async run(args) {
      calls.push(args);
      const output = args.role === 'gate'
        ? { real_probability: 0.9, category: 'customer', category_probability: 0.9, reason: 'a customer' }
        : { tier: 'moderate', rationale: 'pilot expansion' };
      return { output, provider: 'fake', model: `${args.role}-model` };
    },
  };
}

const event = {
  kind: 'outreach', source: 'email', stage: 'reply', ref: 'email:t1', counterparty: 'globex.example',
  title: 'Re: Pilot scope', people: ['Hana Ito <hana.ito@globex.example>'],
  conversation: { channel: 'email', ref: 't1', participants: [{ role: 'party', identity: 'hana.ito@globex.example', name: 'Hana Ito' }], messages: [{ sender: 'hana.ito@globex.example', at: '2026-11-02T09:00:00.000Z', text: 'Can we start the pilot with 10 sites?' }] },
};

test('a judged event\'s prompts contain the company context; with every source off judging still works', async () => {
  const db = await freshDb();
  opened.push(db);
  await updateSettings(db, { 'company.name': 'Northwind Labs', 'company.description': 'Warehouse sensors.' }, null);
  await updateSource(db, keys, actor, await singletonId(db, 'brief'), { text: 'Northwind Labs sells sensors to logistics companies; pilots and renewals matter most.' });
  await createCustomer(db, actor, { name: 'Globex', domain: 'globex.example', relation: 'customer', notes: 'Pilot on 40 sites' });

  const runner = capturingRunner();
  const { context, contextText } = judgeContext({ db, keys, fetch: async () => { throw new Error('no network'); } });
  const prompts = (name, vars) => preparePrompt(db, name, vars);
  const evaluator = createEvaluator({ runner, prompts, company: 'Northwind Labs', context, contextText });
  const verdict = await evaluator.evaluate(event);
  // An outreach stage is classify-only: the gate is its one call, and it reads the context.
  assert.equal(verdict.relevant, true);
  assert.deepEqual(runner.calls.map((c) => c.role), ['gate']);
  const [gate] = runner.calls;
  for (const call of [gate]) {
    assert.match(call.prompt, /Company brief:\nNorthwind Labs sells sensors to logistics companies/);
    assert.match(call.prompt, /- Globex \(globex\.example\): customer\. Pilot on 40 sites/);
  }
  assert.match(gate.prompt, /"companyContext":\{"source":"context","customers":\[\{"name":"Globex"/, 'the customer list is in the evidence too');
  assert.deepEqual(verdict.companyContext.customers.map((c) => c.name), ['Globex']);

  // Every source off: the event is still judged, without context.
  for (const s of await listSources(db)) await updateSource(db, keys, actor, s.id, { enabled: false });
  const bare = capturingRunner();
  const off = await createEvaluator({ runner: bare, prompts, company: 'Northwind Labs', context, contextText }).evaluate({ ...event, ref: 'email:t2' });
  assert.equal(off.relevant, true);
  assert.doesNotMatch(bare.calls[0].prompt, /Company brief:|Globex \(globex/);

  // A failing context source never breaks judging.
  const broken = capturingRunner();
  const failing = await createEvaluator({ runner: broken, prompts, context: async () => { throw new Error('down'); }, contextText: async () => { throw new Error('down'); } }).evaluate({ ...event, ref: 'email:t3' });
  assert.equal(failing.relevant, true);
});
