// The feed's day, month and season messages at their boundaries, on a real board over a real database: the close is 16:00
// Pacific in the test company (test/engine/helpers.js), so it moves an hour in UTC with daylight saving, and a season turns at a Friday close, not on the 1st.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore } from '../engine/helpers.js';
import { createFeed } from '../../src/connectors/slack/feed.js';
import { slackConfig } from '../../src/connectors/slack/config.js';

const ruling = { size: 'L', summary: 's', reason: 'r', promptVersion: 'v', model: 'm' };
async function world(t, start) {
  const { store, clock, db } = await testStore(t, start);
  const requests = [];
  const fetchFn = async (url, init) => { const body = JSON.parse(init.body); requests.push(body); return Response.json({ ok: true, ts: `1.${requests.length}`, channel: body.channel }); };
  const feed = createFeed({ config: slackConfig({ token: 'xoxb-test', channel: 'C0TEST' }), store, fetchFn, sleep: async () => {}, log: () => {} });
  let n = 0;
  const pr = async (player, at, size = 'L') => {
    n += 1;
    await store.upsertPr({ repo: 'northwind/app', number: n, player, author: player, title: `PR ${n}`, url: 'u', mergedAt: at, isRevert: false, reverts: null });
    await store.applyRuling('northwind/app', n, { ...ruling, size });
  };
  // each step: move the clock, run one feed pass, return what it said
  const at = async (iso) => { clock.at = new Date(iso); const before = requests.length; await feed.run({ now: clock.at }); return requests.slice(before); };
  const keys = async () => (await db.query("SELECT key FROM slack_posts WHERE NOT seeded ORDER BY key")).rows.map((r) => r.key);
  return { store, feed, pr, at, keys, requests };
}
const headers = (messages) => messages.map((m) => m.blocks?.find((b) => b.type === 'header')?.text.text).filter(Boolean);
const recaps = (messages) => headers(messages).filter((h) => /Daily recap/.test(h));

test('the daily recap comes with the first pass after the 16:00 Pacific close, in daylight time and in standard time', async (t) => {
  // Fri 30 Oct 2026: PDT, the close is 23:00 UTC.
  const w = await world(t, '2026-10-30T10:00:00Z');
  assert.deepEqual(await w.at('2026-10-30T10:00:00Z'), []); // the first pass only seeds
  await w.pr('cleo', '2026-10-30T18:00:00Z');
  const during = await w.at('2026-10-30T22:59:00Z');
  assert.equal(during.length, 1, 'the PR, not the recap'); // 15:59 PDT
  assert.equal(recaps(during).length, 0);
  const after = await w.at('2026-10-30T23:01:00Z'); // 16:01 PDT
  assert.deepEqual(headers(after).map((h) => h.replace(/^\S+ /, '')), ['Daily recap · Fri, Oct 30']);
  assert.ok((await w.keys()).includes('daily:2026-10-30'));
  assert.deepEqual(await w.at('2026-10-31T01:00:00Z'), [], 'once only');
  // Mon 2 Nov: PST since Sunday; the close is 00:00 UTC the next day, and a recap at 23:01 UTC would be an hour early.
  await w.pr('cleo', '2026-11-02T20:00:00Z');
  assert.equal(recaps(await w.at('2026-11-02T23:30:00Z')).length, 0, 'still the day: 15:30 PST');
  assert.deepEqual(recaps(await w.at('2026-11-03T00:01:00Z')).map((h) => h.replace(/^\S+ /, '')), ['Daily recap · Mon, Nov 2']);
});

test('the day the clocks go back is 25 hours long: its recap waits for 16:00 PST', async (t) => {
  const w = await world(t, '2026-10-31T12:00:00Z');
  await w.at('2026-10-31T12:00:00Z');
  await w.pr('ben', '2026-11-01T10:00:00Z');
  assert.equal(recaps(await w.at('2026-11-01T23:30:00Z')).length, 0); // 16:30 PDT would be past a 24-hour day; it is 15:30 PST
  assert.equal(recaps(await w.at('2026-11-02T00:05:00Z')).filter((h) => /Daily recap · Sun, Nov 1/.test(h)).length, 1);
});

test('the day the clocks go forward closes an hour earlier in UTC', async (t) => {
  const w = await world(t, '2027-03-13T12:00:00Z');
  await w.at('2027-03-13T12:00:00Z');
  await w.pr('ada', '2027-03-14T15:00:00Z', 'S');
  assert.equal(recaps(await w.at('2027-03-14T22:59:00Z')).length, 0); // 15:59 PDT
  const recap = await w.at('2027-03-14T23:01:00Z');
  assert.equal(headers(recap).filter((h) => /Daily recap · Sun, Mar 14/.test(h)).length, 1);
  assert.match(JSON.stringify(recap), /Frozen peak/); // Season 2 is glacier
});

test('a quiet day posts no recap at all', async (t) => {
  const w = await world(t, '2026-11-09T12:00:00Z');
  await w.at('2026-11-09T12:00:00Z');
  assert.deepEqual(await w.at('2026-11-10T01:00:00Z'), []);
  assert.deepEqual(await w.at('2026-11-11T01:00:00Z'), []);
  assert.deepEqual(await w.keys(), []);
});

test('a new boss arrives with the month, in Pacific time', async (t) => {
  const w = await world(t, '2026-11-30T12:00:00Z');
  await w.at('2026-11-30T12:00:00Z');
  assert.deepEqual(await w.at('2026-12-01T07:59:00Z'), []); // 23:59 PST on Nov 30
  const month = await w.at('2026-12-01T08:01:00Z');
  assert.deepEqual(headers(month), ['🌑 December 2026: The Echo']);
  assert.deepEqual(await w.at('2026-12-01T09:00:00Z'), []);
  assert.deepEqual(await w.keys(), ['month:2026-12']);
});

test('a season turns at the Friday close: its end, its winner, the new theme, everyone back to 0', async (t) => {
  const w = await world(t, '2026-12-20T12:00:00Z');
  await w.at('2026-12-20T12:00:00Z');
  await w.pr('cleo', '2026-12-24T20:00:00Z');
  const before = await w.at('2026-12-25T23:30:00Z'); // 15:30 PST on Fri 25 Dec
  assert.ok(!headers(before).some((h) => /Season/.test(h)));
  const turned = await w.at('2026-12-26T00:30:00Z'); // 16:30 PST
  assert.deepEqual(headers(turned), ['🏆 Season 1 is over', '🏔️ Season 2 begins: Frozen peak']);
  assert.match(turned[0].blocks[1].text.text, /\*Cleo\* wins Season 1/);
  assert.match(turned[1].blocks[1].text.text, /back to \*0 LP\*/);
  assert.match(turned[1].blocks[1].text.text, /The Colossus → The Sphinx → The Hydra/);
  assert.deepEqual(await w.at('2026-12-26T06:00:00Z'), []);
  assert.deepEqual((await w.keys()).filter((k) => k.startsWith('season')), ['season-end:1', 'season-start:2']);
  // ...and on 1 January the Colossus, the first boss of the new theme, gets its own arrival.
  assert.deepEqual(headers(await w.at('2027-01-01T08:01:00Z')), ['🌬️ January 2027: The Colossus']);
});
