// Social posts and attendance are separate, read-only kinds of work. All figures here are scored LP, not nominal points.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import fixture from '../src/data/fixture.json' with { type: 'json' };
import * as M from '../src/hud/tools/model.js';
import { frame, penaltyReadout } from '../src/hud/tools/views.js';
import { eventCards, kindLabel, lpPath, matchDays } from '../src/data/lp-events.js';

const day = '2026-12-15', week = M.weekOfDay(day);
const social = { kind: 'social', ref: 'social:post-1', title: 'What we learned building our product', url: 'https://www.linkedin.com/posts/post-1', reason: 'Original, relevant technical insight', source: 'linkedin', type: 'Post', points: 3, lp: 4.2, at: `${day}T18:00:00Z` };
const late = { kind: 'attendance', ref: 'standup:1', title: 'Daily standup', url: 'https://meet.google.com/abc-defg-hij', reason: 'Joined five minutes after start', source: 'calendar', type: 'Late', points: 0, penalty: -3, lp: -1.8, at: `${day}T19:00:00Z` };
const absent = { ...late, ref: 'standup:2', type: 'Absent', reason: 'Attendance evidence confirms absence', penalty: -10, lp: -10, at: `${day}T20:00:00Z` };
const pr = { kind: 'pr', repo: 'northwind/app', number: 1, title: 'A feature', type: 'M', points: 3, lp: 2 };
const outreach = { kind: 'outreach', prospect: 'acme.example', stage: 'reply', type: 'Reply', points: 1 };
// Board events carry only the recentEvents payload, not WORK's type/source/reason/points.
const boardEvent = ({ at, kind, ref, title, url, lp }) => ({ at, kind, ref, title, url, lp });
const player = {
  ...fixture.board.players[0], weeks: [], rating: 90.4, placing: false,
  days: [
    { day: '2026-12-14', lp: 100, gain: 0, close: 0, penalty: 0, delta: 0, change: 0, band: 1 },
    { day, lp: 90.4, gain: 4.2, close: -2, penalty: -11.8, delta: -9.6, change: -9.6, raid: 0, band: 1 },
  ],
  events: [absent, late, social].map(boardEvent),
};
const board = { ...fixture.board, openDay: day, openWeek: week, players: [player] };
const state = ({ tab = 'work', kind, items = [pr, outreach, social, late, absent], board: b = board, player: who = player.id, ...over } = {}) => ({
  board: b, player: who, me: who, tab, week: {}, repo: {}, stage: {}, kind: { [who]: kind },
  art: { portrait: () => '', gem: () => '' }, demo: false, weekMenu: false, readout: null,
  work: { key: `${who}|${b.openWeek}`, status: 'ready', data: { items, waiting: [] } }, ...over,
});

test('WORK routes four kinds explicitly; social, attendance and unknown rows never become PRs', () => {
  const unknown = { kind: 'future-kind', title: 'Not a PR' };
  const split = M.splitWork({ items: [pr, outreach, social, late, absent, unknown] });
  assert.deepEqual(M.WORK_KINDS.map(([id]) => id), ['pr', 'outreach', 'social', 'attendance']);
  assert.deepEqual(split.kinds, ['pr', 'outreach', 'social', 'attendance']);
  assert.deepEqual(split.pr.items, [pr]);
  assert.deepEqual(split.outreach.items, [outreach]);
  assert.deepEqual(split.social.items, [social]);
  assert.deepEqual(split.attendance.items, [late, absent]);
  for (const [id, item] of [['social', social], ['attendance', late]]) {
    assert.equal(M.workKind(M.splitWork({ items: [item] })), id);
    assert.equal(M.workKind(M.splitWork(null), id), id, 'empty kinds stay selected');
  }
  assert.deepEqual(M.splitWork({ items: [unknown] }).pr.items, []);
});

test('LP lookup uses actual LP and same-kind refs, never nominal penalties or undefined outreach refs', () => {
  assert.equal(M.lpOfItem(player, late), -1.8);
  assert.equal(M.lpOfItem(player, { ...late, lp: 0 }), 0, 'the LP floor may absorb the whole penalty');
  assert.equal(M.lpCell(M.lpOfItem(player, late)), '−1.8');
  assert.equal(M.lpOfItem(player, { ...late, lp: undefined }), -1.8);
  assert.equal(M.lpOfItem({ events: [{ kind: 'pr', ref: late.ref, lp: 99 }, late] }, { ...late, lp: undefined }), -1.8);
  assert.equal(M.lpOfItem({ events: [{ ref: 'undefined:undefined', lp: 99 }] }, { kind: 'social' }), null);
  assert.equal(M.lpOfItem({}, { kind: 'attendance', penalty: -10, points: 0 }), null);
});

test('weekly accounting separates task lines, penalties, the close line and raids without double-counting', () => {
  const w = M.weekLp(player, board, week);
  assert.equal(w.gain, 4.2);
  assert.equal(w.penalty, -11.8);
  assert.equal(w.close, -2);
  assert.ok(Math.abs(w.net - (w.gain + w.penalty + w.close + w.raid)) < 1e-9);
  assert.match(M.weekSummary(player, board, week).text, /\+4.2 from tasks · −2.0 at the close · −11.8 penalties · net −9.6 so far/);
  const raided = { ...player, days: [{ ...player.days[1], raid: 110, change: 100.4 }] };
  assert.match(M.weekSummary(raided, board, week).text, /−11.8 penalties · raid \+110 · net \+100.4/);
  const legacy = { ...player, days: player.days.map(({ penalty, ...d }) => d) };
  assert.equal(M.weekLp(legacy, board, week).penalty, 0);
  assert.doesNotMatch(M.weekSummary(legacy, board, week).text, /penalt/);
});

test('event labels do not mistake social or attendance metadata for a PR or outreach', () => {
  assert.equal(kindLabel({ ...social, size: 'L', stage: 'meeting' }), 'Social post');
  assert.equal(kindLabel({ ...late, size: 'M', stage: 'reply' }), 'Late');
  assert.equal(kindLabel(absent), 'Absent');
  assert.equal(kindLabel({ kind: 'attendance' }), 'Attendance');
  const cards = eventCards(board, new Set(), { me: player.id }).cards;
  assert.deepEqual(cards.map((c) => [c.label, c.lp]), [['Social post', 4.2], ['Attendance', -1.8], ['Attendance', -10]]);
});

test('match history preserves negative events and keeps gain and penalties separate', () => {
  const today = matchDays(player, board)[0];
  assert.equal(today.gain, 4.2);
  assert.equal(today.penalty, -11.8);
  assert.equal(today.net, -9.6);
  assert.equal(today.events[1].lp, -1.8);
  assert.equal(today.events[1].url, late.url);
  const attendanceOnly = { ...player, events: [late, absent].map(boardEvent) };
  assert.equal(matchDays(attendanceOnly, board)[0].listed, false, 'attendance is not evidence of listed positive tasks');
});

test('the LP path steps down for attendance and up for social when both totals are covered', () => {
  const path = lpPath(player.days, player.events);
  const steps = path.slice(1).map((p, i) => [path[i], p]).filter(([a, b]) => a[0] === b[0]).map(([a, b]) => b[1] - a[1]);
  assert.equal(steps.length, 4, 'three events, then the close line');
  for (const [i, lp] of [4.2, -1.8, -10, -2].entries()) assert.ok(Math.abs(steps[i] - lp) < 1e-9);
  assert.deepEqual(path.at(-1), [1, 90.4]);
  const partial = lpPath(player.days, [social, late]);
  assert.deepEqual(partial, [[0, 100], [1, 90.4]], 'a partial penalty list must not draw misleading steps');
  const floored = lpPath([{ day: '2026-12-14', lp: 1.8 }, { day, lp: 0, gain: 0, close: 0, penalty: -1.8 }], [late]);
  assert.ok(floored.every(([, lp]) => lp >= 0));
  assert.deepEqual(floored.at(-1), [1, 0]);
});

test('all four counted WORK buttons are available for every player, including empty kinds', () => {
  for (const p of fixture.board.players) {
    const b = { ...board, players: [{ ...player, id: p.id, name: p.name }] };
    for (const kind of ['pr', 'outreach', 'social', 'attendance']) {
      const html = frame(state({ board: b, player: p.id, kind }));
      assert.equal((html.match(/data-act="kind"/g) ?? []).length, 4);
      assert.match(html, new RegExp(`data-kind="${kind}" aria-pressed="true"`));
      assert.match(html, /data-kind="social"[^>]*><span>SOCIAL<\/span><em>1<\/em>/);
      assert.match(html, /data-kind="attendance"[^>]*><span>ATTENDANCE<\/span><em>2<\/em>/);
    }
  }
  assert.match(frame(state({ kind: 'social', items: [] })), /No social posts this week\./);
  assert.match(frame(state({ kind: 'attendance', items: [] })), /No attendance penalties this week\./);
});

test('social and attendance tables show readable evidence and actual signed LP, not nominal points', () => {
  const posts = frame(state({ kind: 'social' }));
  for (const text of [social.title, social.reason, 'LinkedIn', '+4.2']) assert.ok(posts.includes(text), text);
  assert.ok(posts.includes(`href="${social.url}"`));
  assert.doesNotMatch(posts, /THE WEEK BY SIZE|A feature|acme\.example|>PTS?<|POINTS|standup/i);
  const attendance = frame(state({ kind: 'attendance' }));
  for (const text of [late.title, late.reason, absent.reason, 'Calendar', 'Late', 'Absent', '−1.8', '−10.0']) assert.ok(attendance.includes(text), text);
  assert.match(attendance, /class="num dn">−1.8/);
  assert.ok(attendance.includes(`href="${late.url}"`));
  assert.doesNotMatch(attendance, /THE WEEK BY SIZE|−3.0|>PTS?<|POINTS|What we learned/i);
});

test('new tables escape all evidence and reject unsafe links without introducing write controls', () => {
  const evil = '<img src=x onerror=alert(1)>';
  for (const kind of ['social', 'attendance']) {
    const html = frame(state({ kind, items: [{ ...late, kind, title: evil, reason: evil, source: evil, type: evil, url: 'javascript:alert(1)' }] }));
    assert.doesNotMatch(html, /<img|href="javascript:|<form|<input|<textarea|<select|CORRECTIONS|SHADOW MODE|SUBMIT/i);
    assert.ok(html.includes('&lt;img'));
  }
});

test('daily accounting and the selected day readout show penalties separately from tasks and the close line', () => {
  const html = frame(state({ tab: 'weeks' })).replace(/\u00a0/g, ' ');
  assert.match(html, /PENALTIES TODAY<\/dt><dd><span class="dn">−11.8<\/span>/);
  assert.match(html, /\+4.2 from tasks · −2.0 at the close · −11.8 penalties · net −9.6/);
  assert.doesNotMatch(html, /FROM TASKS TODAY<\/dt><dd><span class="up">−/);
});

test('the exported penalty-aware readout handles any selected day, placement and raid without adding penalties twice', () => {
  const text = penaltyReadout(player, board, day).replace(/\u00a0/g, ' ');
  assert.match(text, /−11.8 penalties · net −9.6/);
  assert.doesNotMatch(penaltyReadout(player, board, '2026-12-14'), /penalt/);
  assert.equal(penaltyReadout(player, board, '2026-12-01'), '');
  const p = { ...player, days: [{ ...player.days[1], placing: true, close: 0, raid: 110, change: 102.4 }] };
  assert.match(penaltyReadout(p, board, day).replace(/\u00a0/g, ' '), /±0.0 at the close · −11.8 penalties · raid \+110 · net \+102.4/);
});

test('history shows penalty totals, negative event styling, evidence links and no false positive-task summary', () => {
  const html = frame(state({ tab: 'history' }));
  assert.match(html, /PENALTIES/);
  assert.match(html, /−11.8/);
  assert.match(html, /<b class="dn"[^>]*>−1.8<\/b>/);
  assert.ok(html.includes(`href="${late.url}"`));
  assert.match(html, /ATTENDANCE/);
  assert.match(html, /SOCIAL POST/);
  const b = { ...board, players: [{ ...player, events: [late, absent].map(boardEvent) }] };
  assert.match(frame(state({ tab: 'history', board: b })), /Earlier tasks are not listed here\./);
});

test('rule-book source documents active defaults and evidence safeguards without manual scoring', () => {
  const source = readFileSync(new URL('../src/hud/rules/rules.md', import.meta.url), 'utf8');
  for (const idea of [/attendance defaults/i, /3-minute grace/i, /-45 LP/, /-150 LP/, /never both/i, /declin\w* before.*start/i, /unknown.*pending/i, /no penalty/i, /personal.*original.*relevant/i, /\*\*\+2\*\* points/, /\*\*\+5\*\*/, /two.*game day/i, /cross.?posts.*once/i, /thread.*once/i]) assert.match(source, idea);
  assert.doesNotMatch(source, /Nothing you do can lower it/);
});
