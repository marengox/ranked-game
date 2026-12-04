// Latency instrumentation: every outreach candidate records when it was seen, classified, awarded and applied to LP
// (the board publication that carries its award), on every channel, through offer() and the processing publish.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore, outbound, inbound, meeting, notice, folder, scriptedJudge } from './helpers.js';
import { createOutreachPipeline } from '../../src/engine/outreach-pipeline.js';
import { createProcessing } from '../../src/engine/processing.js';

const AT = '2026-11-18T12:00:00Z';
const plus = (seconds) => new Date(Date.parse(AT) + seconds * 1000);
const iso = (v) => (v ? new Date(v).toISOString() : null);
const timings = async (store) => (await store.query(`SELECT source, ref, occurred_at, seen_at, classified_at, awarded_at, applied_at
  FROM outreach_timings ORDER BY source, ref`)).rows.map((r) => [r.source, r.ref, iso(r.seen_at), iso(r.classified_at), iso(r.awarded_at), iso(r.applied_at)]);

test('every channel records seen, classified, awarded and applied through offer() and the publication', async (t) => {
  const { store, clock } = await testStore(t, AT);
  // Classifying takes the judge 20 seconds; a signed notice is classified first (10 seconds), then scored.
  const judge = scriptedJudge(() => { clock.at = plus(20); return {}; }, {
    classifySignal: async () => { clock.at = plus(10); return { stage: 'deal', counterparty: 'Initech', reason: 'Signed', promptVersion: 'v', model: 'm' }; },
  });
  const pipeline = createOutreachPipeline({ store, judge, now: () => clock.at });
  const receipt = await pipeline.offer([
    outbound('t1', 'ada', 'pat@acme.example', '2026-11-18T11:59:00Z'),
    meeting('m1', 'ben', 'kim@globex.example', '2026-11-18T11:58:00Z'),
    notice('n1', 'cleo', '2026-11-18T11:57:00Z', 'Signed: Initech order form'),
    folder('f1', 'Umbrella', '2026-11-18T11:56:00Z'),
  ]);
  assert.equal(receipt.counted, 5);
  const seen = iso(plus(0)), judged = iso(plus(20));
  assert.deepEqual(await timings(store), [
    ['calendar', 'm1', seen, judged, judged, null],
    ['drive', 'drive:f1', seen, judged, judged, null],
    ['email', 't1', seen, judged, judged, null],
    ['email', 't1:outreach', seen, judged, judged, null],
    ['signed', 'n1', seen, judged, judged, null],
  ]);
  // The award is applied to LP when the board version it landed in is published.
  clock.at = plus(25);
  const processing = createProcessing({ store, now: () => clock.at, setInterval: () => 0, clearInterval: () => {} });
  await processing.publish();
  assert.ok((await timings(store)).every((row) => row[5] === iso(plus(25))));
  const { rows: [first] } = await store.query("SELECT occurred_at FROM outreach_timings WHERE source = 'email' AND ref = 't1:outreach'");
  assert.equal(iso(first.occurred_at), '2026-11-18T10:59:00.000Z', 'dated by the message');
});

test('the first sighting holds; a rejection is classified but never awarded; a later award waits for its own publication', async (t) => {
  const { store, clock } = await testStore(t, AT);
  let relevant = false;
  const pipeline = createOutreachPipeline({ store, judge: scriptedJudge(() => ({ relevant })), now: () => clock.at });
  await pipeline.offer([inbound('no', 'ada', 'sales@vendor.example', '2026-11-18T11:00:00Z')]);
  clock.at = plus(30);
  await pipeline.offer([inbound('no', 'ada', 'sales@vendor.example', '2026-11-18T11:00:00Z')]);
  assert.deepEqual(await timings(store), [['email', 'no', iso(plus(0)), iso(plus(0)), null, null]]);

  const processing = createProcessing({ store, now: () => clock.at, setInterval: () => 0, clearInterval: () => {} });
  relevant = true;
  await pipeline.offer([inbound('yes', 'ada', 'pat@acme.example', '2026-11-18T11:00:00Z')]);
  clock.at = plus(40);
  await processing.publish();
  clock.at = plus(50);
  await processing.publish();
  assert.deepEqual(await timings(store), [
    ['email', 'no', iso(plus(0)), iso(plus(0)), null, null],
    ['email', 'yes', iso(plus(30)), iso(plus(30)), iso(plus(30)), iso(plus(40))],
  ]);
});
