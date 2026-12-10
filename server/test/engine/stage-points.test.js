// Pipeline stages score fixed points from the admin's table (RULES.outreach): the judge only classifies (valid or not)
// on the gate's fast model, with no impact-scorer call, and the table is read when an award is settled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore, fakePrompts, outbound, inbound, meeting } from './helpers.js';
import { createEvaluator } from '../../src/engine/relevance.js';
import { createJudge } from '../../src/engine/judge.js';
import { createOutreachPipeline } from '../../src/engine/outreach-pipeline.js';
import { DEFAULT_RULES, DEFAULT_IMPACT_TIERS, RULES, setRules } from '../../src/engine/rules.js';
import { impactRuling } from '../../src/engine/judge.js';
import { pointsFor } from '../../src/connectors/social/core.js';

const AT = '2026-11-18T12:00:00Z';
// The engine suites pin a legacy table; these tests run on the defaults.
const DEFAULTS = { settings: { 'rules.scoring': DEFAULT_RULES } };
// A runner that answers every gate call with `real` (0..1) and records every call; a scorer call is a test failure.
function runner(real = 0.95) {
  const calls = [];
  return {
    calls,
    async run(args) {
      calls.push(args);
      if (args.role === 'gate' && args.schemaName === 'relevance_gate') return { output: { real_probability: real, category: real >= 0.5 ? 'customer' : 'not_relevant', category_probability: 0.9, reason: 'A real customer.' }, provider: 'fake', model: 'fast' };
      if (args.schemaName === 'signal_judge') return { output: { stage: 'deal', counterparty: 'Acme', reason: 'Signed' }, provider: 'fake', model: args.role };
      throw new Error(`unexpected ${args.role} call`);
    },
  };
}
const judgeOn = (run) => ({ evaluator: createEvaluator({ runner: run, prompts: fakePrompts }) });
const awards = async (store) => (await store.ledgerRows()).filter((r) => r.kind === 'outreach').map((r) => Number(r.points)).sort((a, b) => a - b);

test('the default points table is 1, 4, 12, 25, 60', () => {
  assert.deepEqual(DEFAULT_RULES.outreach, { outreach: 1, reply: 4, meeting: 12, qualified: 25, deal: 60 });
});

test('PRs and social posts keep AI tiers: PR S/M/L 3/8/20, a social post 2, a substantial one 5; no tier is outreach', () => {
  assert.deepEqual(DEFAULT_RULES.sizes, { none: 0, S: 3, M: 8, L: 20 });
  assert.deepEqual(DEFAULT_RULES.social, { dailyCap: 2, post: 2, substantial: 5 });
  assert.deepEqual(DEFAULT_IMPACT_TIERS.map((t) => t.points), [0, 2, 3, 5, 8, 20]);
  for (const tier of DEFAULT_IMPACT_TIERS) assert.doesNotMatch(tier.description, /outreach|reply|meeting|qualified|deal|NDA/i, tier.id);
  setRules(DEFAULT_RULES, DEFAULT_IMPACT_TIERS);
  // The scorer's tier sets a PR's points and its size bucket; a social post is bucketed to post or substantial.
  const pr = (id) => impactRuling({ points: DEFAULT_IMPACT_TIERS.find((t) => t.id === id).points }, 'PR');
  assert.deepEqual(['small', 'significant', 'major'].map(pr).map((r) => [r.size, r.points]), [['S', 3], ['M', 8], ['L', 20]]);
  const post = (tier) => pointsFor({ relevant: true, tier, rationale: 'A post.' });
  assert.deepEqual(['minimal', 'small', 'moderate', 'major'].map(post), [2, 2, 5, 5]);
});

test('a pipeline stage is classified on the fast model only and scores its table points', async (t) => {
  const { store, clock } = await testStore(t, AT, DEFAULTS);
  const run = runner();
  const pipeline = createOutreachPipeline({ store, judge: judgeOn(run), now: () => clock.at });
  const receipt = await pipeline.offer([outbound('opened', 'ada', 'pat@acme.example', AT), meeting('call', 'ada', 'kim@initech.example', AT)]);
  assert.deepEqual(receipt, { counted: 3, rejected: 0, waiting: 0 });
  assert.deepEqual(await awards(store), [1, 4, 12], 'outreach, reply and meeting score the table');
  assert.deepEqual(run.calls.map((c) => c.role), ['gate', 'gate', 'gate'], 'no impact-scorer call');
  const verdict = await store.getVerdict('outreach', 'calendar:call');
  assert.equal(verdict.scorePending, false); assert.equal(verdict.rationale, 'A real customer.');
});

test('the classifier has the veto on every pipeline stage, conversations included', async (t) => {
  const { store, clock } = await testStore(t, AT, DEFAULTS);
  const run = runner(0.1);
  const pipeline = createOutreachPipeline({ store, judge: judgeOn(run), now: () => clock.at });
  assert.deepEqual(await pipeline.offer([inbound('vendor', 'ben', 'sales@vendor.example', AT), meeting('demo', 'ben', 'sales@vendor.example', AT)]), { counted: 0, rejected: 2, waiting: 0 });
  assert.deepEqual(await awards(store), []);
  assert.ok(run.calls.every((c) => c.role === 'gate'));
});

test('a points table edit applies only to awards settled after it', async (t) => {
  const { store, clock } = await testStore(t, AT, DEFAULTS);
  t.after(() => setRules());
  const pipeline = createOutreachPipeline({ store, judge: judgeOn(runner()), now: () => clock.at });
  await pipeline.offer([inbound('first', 'ada', 'pat@acme.example', AT)]);
  setRules({ ...RULES, outreach: { ...RULES.outreach, reply: 5 } });
  await pipeline.offer([inbound('second', 'cleo', 'kim@initech.example', AT)]);
  assert.deepEqual(await awards(store), [4, 5], 'the earlier reply keeps its 4 points');
});

test('signed-document notices are classified on the fast model', async () => {
  const run = runner();
  const judge = createJudge({ runner: run, prompts: fakePrompts });
  const ruling = await judge.classifySignal({ sender: 'dse@docusign.net', subject: 'Completed', at: AT, player: 'Ada' });
  assert.equal(ruling.stage, 'deal');
  assert.deepEqual(run.calls.map((c) => c.role), ['gate']);
});
