// Per-kind normalisation (rules.normalize): each family's daily points are rescaled by how big a typical active day of that
// family has been across the roster over the previous days, so an engineering lane with big PR days and a sales lane with
// small outreach days play on equal terms. Off by default.
import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreRoster, familyOf, curve } from '../../src/engine/scoring.js';
import { DEFAULT_RULES, RULES, checkRules } from '../../src/engine/rules.js';
import { addDays, closeInstant } from '../../src/engine/weeks.js';

const dayStart = (day) => closeInstant(addDays(day, -1)).getTime();
const at = (day, hour = 12) => new Date(dayStart(day) + hour * 3_600_000);
const END = (day) => closeInstant(day);
const N = (n, from = '2026-11-02') => Array.from({ length: n }, (_, i) => addDays(from, i));
const round = (x, places = 6) => Math.round(x * 10 ** places) / 10 ** places;
const play = (roster, options = {}) => scoreRoster(Object.entries(roster).map(([id, events]) => ({ id, events })), options);
const pr = (day, hour, points) => ({ at: at(day, hour), points, kind: 'pr' });
const out = (day, hour, points) => ({ at: at(day, hour), points, kind: 'outreach' });
const social = (day, hour, points) => ({ at: at(day, hour), points, kind: 'social' });

// MMR off, so a day's LP is the curve of its gap alone.
const BASE = { ...RULES, mmrWeight: 0 };
const ON = { ...BASE, normalize: { enabled: true, windowDays: 28, minActiveDays: 5 } };
const days = N(12);
// ada ships a 20-point PR every day, ben books 4 points of outreach every day.
const lanes = () => ({ ada: days.map((d) => pr(d, 2, 20)), ben: days.map((d) => out(d, 3, 4)) });

test('the rule: off by default, with a 28-day window and at least 5 active days per family', () => {
  assert.deepEqual(DEFAULT_RULES.normalize, { enabled: false, windowDays: 28, minActiveDays: 5 });
  assert.equal(checkRules(DEFAULT_RULES), null);
  assert.equal(checkRules({ ...DEFAULT_RULES, normalize: { enabled: true, windowDays: 14, minActiveDays: 3 } }), null);
  for (const normalize of [undefined, null, [], { windowDays: 28, minActiveDays: 5 }, { enabled: 'yes', windowDays: 28, minActiveDays: 5 },
    { enabled: true, windowDays: 0, minActiveDays: 5 }, { enabled: true, windowDays: 2.5, minActiveDays: 5 }, { enabled: true, windowDays: 28, minActiveDays: 0 }, { enabled: true, windowDays: 400, minActiveDays: 5 }]) {
    assert.match(checkRules({ ...DEFAULT_RULES, normalize }), /^normalize /, JSON.stringify(normalize));
  }
});

test('families: engineering (PRs, commits and their corrections), pipeline (every outreach stage), social; attendance is none', () => {
  for (const kind of ['pr', 'direct', 'ship', 'revert']) assert.equal(familyOf({ kind }), 'engineering', kind);
  for (const kind of ['outreach', 'outreach-reversal']) assert.equal(familyOf({ kind }), 'pipeline', kind);
  assert.equal(familyOf({ kind: 'social' }), 'social');
  assert.equal(familyOf({ kind: 'attendance' }), null);
  // An admin correction belongs to the family of the event it corrects (its ref starts with that event's key).
  assert.equal(familyOf({ kind: 'override', ref: 'acme/app#12@admin@x' }), 'engineering');
  assert.equal(familyOf({ kind: 'override', ref: 'outreach:entry:meeting@admin@x' }), 'pipeline');
  assert.equal(familyOf({ kind: 'override', ref: 'verdict:social:post-1@dispute@x' }), 'social');
  assert.equal(familyOf({ kind: 'override', ref: 'verdict:direct:abc@admin@x' }), 'engineering');
});

test('disabled, the scorer is exactly as before', () => {
  const roster = { ...lanes(), cleo: [social(days[3], 1, 5), { at: at(days[4], 1), points: -3, kind: 'attendance' }] };
  const before = play(roster, { rules: BASE, now: END(days.at(-1)) });
  const { normalize, ...withoutKey } = BASE;
  assert.deepEqual(play(roster, { rules: withoutKey, now: END(days.at(-1)) }), before, 'rules saved before the key');
  assert.deepEqual(play(roster, { rules: { ...BASE, normalize: { ...ON.normalize, enabled: false } }, now: END(days.at(-1)) }), before);
  // and the engineer keeps winning every day on raw points
  assert.ok(before.ada.days.every((d) => d.delta > 0));
});

test('enabled, an engineer with big PR days and a seller with small outreach days reach parity', () => {
  const { ada, ben } = play(lanes(), { rules: ON, now: END(days.at(-1)) });
  // The first 5 days have too little history: no rescaling, so ada leads on raw points.
  for (const i of [0, 1, 2, 3, 4]) assert.deepEqual([ada.days[i].points, ben.days[i].points], [20, 4]);
  assert.ok(ada.days[4].lp > 0 && ben.days[4].lp === 0);
  // From the 6th day each family has 5 active days: engineering's typical day is 20, pipeline's 4, and K (the typical
  // active day of all work) is the median of five 20s and five 4s, 12. Both days score 12: level, so LP stands still.
  for (const i of [5, 6, 7, 8, 9, 10, 11]) {
    assert.deepEqual([round(ada.days[i].points), round(ben.days[i].points)], [12, 12], days[i]);
    assert.deepEqual([round(ada.days[i].delta), round(ben.days[i].delta)], [0, 0]);
  }
  assert.equal(round(ada.days.at(-1).lp), round(ada.days[4].lp));
});

test('factors come from prior days only: a huge day is scaled by what the days before it set, event lines included', () => {
  const roster = lanes();
  const big = days[8];
  roster.ada = roster.ada.map((e) => (e.at.getTime() === at(big, 2).getTime() ? pr(big, 2, 100) : e));
  const { ada, ben } = play(roster, { rules: ON, now: END(days.at(-1)) });
  const i = days.indexOf(big);
  // ada's 100 counts at the engineering factor known when the day opened (12 / 20), and ben's day is untouched by it.
  assert.equal(round(ada.days[i].points), 60);
  assert.equal(round(ben.days[i].points), 12);
  // The event line moved LP by the curve of the scaled points against the median at that moment (ada scored first: the
  // median of 60 and 0 is 30).
  const line = ada.events.find((e) => e.day === big);
  assert.equal(round(line.gain), round(curve(30, ON)));
  assert.equal(line.points, 100, 'the event keeps its raw points');
  // The next day's factors see the big day: engineering's median of five days in the window is still 20.
  assert.equal(round(ada.days[i + 1].points), round(ben.days[i + 1].points));
});

test('a thin family is not rescaled until it has enough active days in the window', () => {
  // cleo posts 5 points on social every other day; ada and ben keep their lanes, and dan ships PRs like ada.
  const posts = days.filter((_, i) => i % 2 === 0);
  const roster = { ...lanes(), dan: days.map((d) => pr(d, 5, 20)), cleo: posts.map((d) => social(d, 4, 5)) };
  const { cleo } = play(roster, { rules: ON, now: END(days.at(-1)) });
  const row = (d) => cleo.days.find((x) => x.day === d);
  // Before day 10 the window holds fewer than 5 social days: norm = K, so the post scores its raw 5.
  for (const d of posts.slice(0, 5)) assert.equal(round(row(d).points), 5, d);
  // On day 10 there are 5 prior social days at 5, and K is the median of all 35 active days (twenty 20s, ten 4s, five 5s):
  // 20. The post scores 5 × 20 ÷ 5 = 20.
  assert.equal(round(row(posts[5]).points), 20);
});

test('the window is admin-set: history older than windowDays drops out', () => {
  // ada works the first 6 days only; with a 3-day window the engineering factor is unknown again a week later.
  const quiet = N(14);
  const roster = { ada: [...quiet.slice(0, 6).map((d) => pr(d, 2, 20)), pr(quiet[13], 2, 20)], ben: quiet.map((d) => out(d, 3, 4)) };
  const rules = { ...ON, normalize: { enabled: true, windowDays: 3, minActiveDays: 2 } };
  const { ada, ben } = play(roster, { rules, now: END(quiet.at(-1)) });
  // On day 4, the 3 prior days hold three 20s and three 4s: K = 12, so both score 12.
  assert.deepEqual([round(ada.days[3].points), round(ben.days[3].points)], [12, 12]);
  // On day 14 only ben's three 4s are in the window: engineering has no history (norm = K = 4), pipeline is 4.
  assert.deepEqual([round(ada.days[13].points), round(ben.days[13].points)], [20, 4]);
});

test('work on days outside every season still sets the factors of the season that follows', () => {
  // The season opens on day 7; the six days before it are history only (nothing is played on them).
  const opens = days[6];
  const { ada, ben } = play(lanes(), { rules: ON, now: END(days.at(-1)), seasonOf: (d) => (d < opens ? null : 1) });
  assert.equal(ada.days[0].day, opens);
  assert.deepEqual([round(ada.days[0].points), round(ben.days[0].points)], [12, 12], 'normalised from the first day of the season');
  assert.equal(ada.days.at(-1).lp, 0);
});

test('attendance and raid LP stay flat and are never rescaled', () => {
  const roster = lanes();
  roster.ada.push({ at: at(days[10], 1), points: -3, kind: 'attendance' });
  const raidDays = [days[11]];
  const on = play(roster, { rules: ON, now: END(days.at(-1)), raidDays });
  assert.equal(on.ada.days[10].penalty, -3);
  assert.equal(on.ada.days[11].raid, ON.raid);
  assert.equal(on.ben.days[11].raid, ON.raid);
});
