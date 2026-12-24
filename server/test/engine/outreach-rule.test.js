// What the outreach rule (prompts/relevance-gate.md) is for, end to end: the gate's category decides whether a thread
// scores, and a supplier or a network contact scores like any other. The fake gate answers as the rule says for each invented
// thread, after checking that it was shown the rule and the thread.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { testStore, conversation } from './helpers.js';
import { createEvaluator } from '../../src/engine/relevance.js';
import { createOutreachPipeline } from '../../src/engine/outreach-pipeline.js';

const AT = '2026-11-18T12:00:00Z';
const GATE = readFileSync(new URL('../../prompts/relevance-gate.md', import.meta.url), 'utf8');
const thread = (ref, party, title, text) => conversation(ref, 'ada', [{ from: 'ada@northwind.example', to: [party], at: '2026-11-18T09:00:00Z', text }], { title });

const THREADS = [
  [thread('trial', 'mo@fieldmaps.example', 'Trial for the Contoso site study', 'Could we start the free trial of your map data for our customer project this week?'), 'partner'],
  [thread('contract', 'ann@payday.example', 'Payroll agreement', 'We are happy with the terms. Please send the agreement to sign.'), 'supplier'],
  [thread('quote', 'bo@wagely.example', 'Pricing', 'What would payroll for ten people cost with you?'), 'supplier'],
  [thread('invoice', 'cy@payslip.example', 'Invoice 104', 'Could you resend the invoice for October?'), 'supplier'],
  [conversation('intro', 'ada', [{ from: 'ada@northwind.example', to: ['ana@harbour.example', 'bo@initech.example'], at: '2026-11-18T09:00:00Z', text: 'Ana, meet Bo. I will let you two take it from here.' }], { title: 'Ana <> Bo intro' }), 'network'],
  [thread('raise', 'di@harbourfund.example', 'A friend is raising', 'Would you look at a friend\'s seed round?'), 'network'],
  [thread('pitch', 'ed@leadgen.example', 'Re: 40 leads a week', 'No thanks, not for us.'), 'not_relevant'],
  [thread('dinner', 'fay@supperclub.example', 'Founders dinner', 'Count me in for Thursday.'), 'not_relevant'],
];

test('suppliers count for any dealing and network contacts for introductions and raises; a turned-down pitch and a group event do not', async (t) => {
  const { store, clock } = await testStore(t, AT);
  const runner = { async run({ prompt }) {
    assert.match(prompt, /The outreach rule\./);
    const [item, category] = THREADS.find(([c]) => prompt.includes(c.messages[0].text));
    assert.ok(prompt.includes(item.title));
    return { output: { category, category_probability: 0.95, real_probability: category === 'not_relevant' ? 0.05 : 0.95, reason: 'By the rule.' }, provider: 'fake', model: 'fast' };
  } };
  const judge = { evaluator: createEvaluator({ runner, prompts: async () => ({ text: GATE, version: 'v' }) }) };
  await createOutreachPipeline({ store, judge, now: () => clock.at }).offer(THREADS.map(([item]) => item));
  assert.deepEqual((await store.ledgerRows()).filter((r) => r.kind === 'outreach').map((r) => r.ref).sort(),
    ['ana@harbour.example', 'ann@payday.example', 'bo@initech.example', 'bo@wagely.example', 'cy@payslip.example', 'di@harbourfund.example', 'mo@fieldmaps.example'].map((party) => `${party}:outreach`));
  const verdict = async (ref) => { const v = await store.getVerdict('outreach', `email:${ref}:outreach`); return [v.relevant, v.category]; };
  assert.deepEqual(await verdict('trial'), [true, 'partner']);
  for (const ref of ['contract', 'quote', 'invoice']) assert.deepEqual(await verdict(ref), [true, 'supplier'], ref);
  for (const ref of ['intro', 'raise']) assert.deepEqual(await verdict(ref), [true, 'network'], ref);
  for (const ref of ['pitch', 'dinner']) assert.deepEqual(await verdict(ref), [false, 'not_relevant'], ref);
});
