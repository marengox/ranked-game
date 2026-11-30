import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore, legacyEvaluator as createEvaluator } from '../../engine/helpers.js';
import { counterpartyOf, nameMatches, createExa, createEnricher } from '../../../src/connectors/google/enrich.js';
import { buildGateRequest } from '../../../src/engine/relevance.js';
import { syncOutreach } from '../../../src/connectors/google/sync.js';

const reply = (status, body) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const exaHit = (extra = {}) => ({
  results: [{
    title: 'Papadimos Group | Acoustic & Vibration Consultants',
    url: 'https://www.papadimosgroup.com/about',
    summary: 'Acoustic and vibration engineering consultants serving architecture and data centers since 2005.',
    text: 'Papadimos Group provides acoustic consulting.',
    ...extra,
  }],
});

test('what to look up: a domain, or a name, only for outreach that came from mail, calendar or a signed notice', () => {
  assert.deepEqual(counterpartyOf({ kind: 'outreach', source: 'calendar', prospect: 'Fortescue.com' }), { domain: 'fortescue.com' });
  assert.deepEqual(counterpartyOf({ kind: 'outreach', source: 'gmail', prospect: 'fortescue.com#thread1' }), { domain: 'fortescue.com' });
  assert.equal(counterpartyOf({ kind: 'outreach', source: 'gmail', prospect: 'gmail.com' }), null, 'free mail is not a company');
  assert.equal(counterpartyOf({ kind: 'outreach', source: 'gmail', prospect: 'northwind.example' }), null, 'never ourselves');
  assert.equal(counterpartyOf({ kind: 'outreach', source: 'gmail', prospect: 'jane@gmail.com' }), null);
  assert.equal(counterpartyOf({ kind: 'outreach', source: 'drive', prospect: 'repas' }), null, 'a Customers folder already says what it is');
  assert.equal(counterpartyOf({ kind: 'outreach', source: 'claim', prospect: 'acme.com' }), null);
  assert.equal(counterpartyOf({ kind: 'pr', source: 'signed', prospect: 'acme.com' }), null);
  assert.deepEqual(counterpartyOf({ kind: 'outreach', source: 'signed', counterparty: 'Hustle & Trust Ventures (Eli Gordon)' }), { name: 'Hustle & Trust Ventures' });
  assert.equal(counterpartyOf({ kind: 'outreach', source: 'signed', prospect: 'ab' }), null);
  assert.equal(counterpartyOf({ kind: 'outreach', source: 'signed' }), null);
});

test('a name lookup is kept only when the result clearly carries that name', () => {
  assert.equal(nameMatches('jhp engineering and design', { title: 'JHP Engineering and Design Services Inc.', domain: 'jhpengineering.com' }), true);
  assert.equal(nameMatches('lorica ai', { title: 'Lorica Cybersecurity', domain: 'lorica.ai' }), true, 'the domain label counts');
  assert.equal(nameMatches('Ada Bain', { title: 'Bain & Company', domain: 'bain.com' }), false);
  assert.equal(nameMatches('the papadimos group', { title: 'Papadimos Group', domain: 'papadimosgroup.com' }), true);
  assert.equal(nameMatches('repas', { title: 'Acme Robotics', domain: 'acme.com' }), false);
});

test('Exa client: request shape, profile, and what counts as a miss or a failure', async () => {
  const seen = [];
  const call = (status, body) => createExa({ apiKey: 'exa-key', fetch: async (url, init) => { seen.push({ url, init }); return reply(status, body)(); } });
  const profile = await call(200, exaHit())({ domain: 'papadimosgroup.com' });
  assert.equal(seen[0].url, 'https://api.exa.ai/search');
  assert.equal(seen[0].init.headers['x-api-key'], 'exa-key');
  const domainBody = JSON.parse(seen[0].init.body);
  assert.deepEqual(domainBody.includeDomains, ['papadimosgroup.com']);
  assert.deepEqual(profile, {
    source: 'exa',
    lookedUpBy: 'domain',
    searched: 'papadimosgroup.com',
    matched: 'Papadimos Group',
    domain: 'papadimosgroup.com',
    description: 'Acoustic and vibration engineering consultants serving architecture and data centers since 2005.',
    url: 'https://www.papadimosgroup.com/about',
  });
  const byName = await call(200, exaHit())({ name: 'the papadimos group' });
  const nameBody = JSON.parse(seen[1].init.body);
  assert.equal(nameBody.category, 'company');
  assert.equal(byName.lookedUpBy, 'name');
  assert.equal(await call(200, exaHit({ title: 'Bain & Company', url: 'https://bain.com' }))({ name: 'Ada Bain' }), null, 'a different company is dropped');
  assert.equal((await call(200, exaHit({ title: 'Bain & Company', url: 'https://bain.com' }))({ domain: 'bain.com' })).matched, 'Bain & Company', 'a domain is exact');
  assert.equal(await call(400, { error: 'bad request' })({ name: 'Nobody Corp' }), null);
  assert.equal(await call(200, { results: [] })({ domain: 'x.com' }), null);
  await assert.rejects(call(402, {})({ domain: 'x.com' }), (e) => e.fatal === true);
  await assert.rejects(call(500, {})({ domain: 'x.com' }), (e) => e.transient === true && !e.fatal);
  assert.equal(await call(200, exaHit({ title: '00:00', url: 'https://hydra.inc', summary: 'No company information was provided.', text: '' }))({ domain: 'hydra.inc' }), null, 'a placeholder is not a profile');
  assert.equal(await call(200, exaHit({ summary: '', text: '' }))({ domain: 'x.com' }), null, 'a title alone says nothing');
  await assert.rejects(createExa({ apiKey: 'k', fetch: async () => { throw new Error('boom'); } })({ domain: 'x.com' }), (e) => e.transient === true);
});

test('Exa rate limit: a 429 waits and retries, then gives up; the enricher bounds concurrent lookups', async () => {
  const waits = []; let n = 0;
  const flaky = createExa({ apiKey: 'k', sleep: async (ms) => { waits.push(ms); }, fetch: async () => (++n < 3 ? { ok: false, status: 429, headers: { get: () => '3' }, json: async () => ({}) } : reply(200, exaHit())()) });
  assert.equal((await flaky({ domain: 'papadimosgroup.com' })).matched, 'Papadimos Group'); assert.deepEqual(waits, [3000, 3000]);
  const stuck = createExa({ apiKey: 'k', retries: 1, sleep: async () => {}, fetch: async () => ({ ok: false, status: 429, headers: { get: () => null }, json: async () => ({}) }) });
  await assert.rejects(stuck({ domain: 'x.com' }), (e) => e.transient === true);
  const state = new Map(); const store = { getState: async (k) => state.get(k) ?? null, setState: async (k, v) => { state.set(k, v); } };
  let live = 0, peak = 0;
  const enrich = createEnricher({ concurrency: 2, store, lookup: async () => { live++; peak = Math.max(peak, live); await new Promise((done) => setTimeout(done, 10)); live--; return { matched: 'x' }; } });
  await Promise.all(['a.com', 'b.com', 'c.com', 'd.com', 'e.com'].map((prospect) => enrich({ kind: 'outreach', source: 'calendar', prospect })));
  assert.equal(peak, 2); assert.equal(state.size, 5);
});

test('enricher: one lookup per counterparty, misses expire sooner, failures are never cached, a bad key pauses it', async () => {
  const state = new Map(); const store = { getState: async (k) => state.get(k) ?? null, setState: async (k, v) => { state.set(k, v); } };
  let clock = 1_000_000, calls = [], mode = 'ok'; const logged = [];
  const lookup = async (who) => { calls.push(who); if (mode === 'fatal') throw Object.assign(new Error('HTTP 402'), { fatal: true }); if (mode === 'down') throw Object.assign(new Error('HTTP 503'), { transient: true }); return who.name === 'nobody' ? null : { matched: 'Acme' }; };
  const enrich = createEnricher({ store, lookup, now: () => clock, log: (e) => logged.push(e) });
  const ev = (prospect, source = 'calendar') => ({ kind: 'outreach', source, prospect });
  const [a, b] = await Promise.all([enrich(ev('acme.com')), enrich(ev('acme.com'))]);
  assert.deepEqual([a, b], [{ matched: 'Acme' }, { matched: 'Acme' }]); assert.equal(calls.length, 1, 'parallel events share one lookup');
  await enrich(ev('acme.com')); assert.equal(calls.length, 1, 'cached');
  clock += 80 * 86_400_000; await enrich(ev('acme.com')); assert.equal(calls.length, 1, 'a hit lasts 90 days');
  clock += 11 * 86_400_000; await enrich(ev('acme.com')); assert.equal(calls.length, 2, 'then it is refreshed');
  assert.equal(await enrich(ev('nobody', 'signed')), null); await enrich(ev('nobody', 'signed')); assert.equal(calls.length, 3, 'a miss is cached');
  clock += 8 * 86_400_000; await enrich(ev('nobody', 'signed')); assert.equal(calls.length, 4, 'a miss lasts 7 days');
  mode = 'down'; assert.equal(await enrich(ev('flaky.com')), null); assert.equal(state.has('counterparty_profile:domain:flaky.com'), false, 'a failure is not cached');
  const afterDown = calls.length; assert.equal(await enrich(ev('flaky2.com')), null); assert.equal(calls.length, afterDown, 'a failing API pauses lookups for a couple of minutes');
  clock += 3 * 60_000; mode = 'ok';
  mode = 'fatal'; assert.equal(await enrich(ev('first.com')), null); const before = calls.length;
  assert.equal(await enrich(ev('second.com')), null); assert.equal(calls.length, before, 'a rejected key pauses lookups');
  assert.ok(logged.includes('ranked_enrich_paused'));
  clock += 11 * 60_000; mode = 'ok'; assert.deepEqual(await enrich(ev('second.com')), { matched: 'Acme' }, 'and resumes later');
  assert.equal(await enrich(ev('drive-thing', 'drive')), null);
  assert.equal(await enrich({ kind: 'pr' }), null);
});

test('the evaluator gives the gate the profile, keeps it on the verdict, and survives a failed lookup', async () => {
  const sent = []; const profile = { source: 'exa', matched: 'Papadimos Group', description: 'Acoustic consultants.' };
  const client = async (_path, body) => { sent.push(body.input); return { answers: [{ name: 'real', type: 'predicate', probability: 1 }, { name: 'category', type: 'choice', choice: 'customer', probabilities: [{ value: 'not_relevant', probability: 0.1 }] }] }; };
  const run = async () => ({ tier: 'minimal', rationale: 'ok' });
  const ev = { kind: 'outreach', ref: 'a', source: 'signed', stage: 'qualified', prospect: 'the papadimos group' };
  const verdict = await createEvaluator({ client, run, enrich: async () => profile }).evaluate(ev);
  assert.match(sent[0], /Evidence[^\n]*:\n\{"parties"/, 'what was looked up comes first in the evidence'); assert.match(sent[0], /Acoustic consultants/);
  assert.deepEqual(verdict.parties, [{ party: 'the papadimos group', people: [], role: 'named in the signed notice', profile }]);
  const failing = await createEvaluator({ client, run, enrich: async () => { throw new Error('down'); } }).evaluate({ ...ev, ref: 'b' });
  assert.equal(failing.parties[0].profile, undefined); assert.doesNotMatch(sent[1], /"profile"/);
  let asked = 0; const counting = createEvaluator({ client, run, enrich: async () => { asked++; return profile; } });
  await counting.evaluate({ kind: 'pr', ref: 'p' }); assert.equal(asked, 0, 'code is not looked up');
  await counting.evaluate(ev, { previous: { ...failing, relevant: true, scorePending: true } }); assert.equal(asked, 0, 'a gate that already ran is not asked again');
  assert.match(buildGateRequest({ ...ev, parties: verdict.parties }).input, /Papadimos Group/);
});

test('a sync pass looks the counterparty up once, shows it to the gate and keeps it with the stored evidence', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  const lookups = []; const inputs = [];
  const enrich = createEnricher({ store, lookup: async (who) => { lookups.push(who); return { source: 'exa', matched: 'Acme Robotics', description: 'Builds robots.' }; } });
  const evaluator = createEvaluator({ enrich, client: async (_p, body) => { inputs.push(body.input); return { answers: [{ name: 'real', type: 'predicate', probability: 1 }, { name: 'category', type: 'choice', choice: 'customer' }] }; }, run: async () => ({ tier: 'minimal', rationale: 'Useful' }) });
  const rows = [{ prospect: 'acme.example', ref: 'r1', title: 'Hello', player: 'ada', at: '2026-11-18T11:00:00Z' }];
  await syncOutreach({ store, source: { replies: async () => rows, meetings: async () => [] }, judge: { evaluator }, now: '2026-11-18T12:00:00Z' });
  assert.deepEqual(lookups, [{ domain: 'acme.example' }]);
  assert.match(inputs[0], /Acme Robotics/);
  const stored = await store.getVerdict('outreach', 'gmail:r1');
  assert.equal(stored.evidence.parties[0].profile.matched, 'Acme Robotics');
  assert.ok(await store.getState('counterparty_profile:domain:acme.example'));
});
