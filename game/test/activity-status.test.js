import test from 'node:test';
import assert from 'node:assert/strict';
import { activityHTML, createActivityStatus } from '../src/hud/activity-status.js';
import { loadBoard, getJson } from '../src/data/index.js';

test('processing states show detected, judging and delayed work without predicted LP', () => {
  const html = activityHTML({ counts: { detected: 1, judging: 2, delayed: 1 }, items: [
    { title: 'New merge', player: 'ben', state: 'detected' },
    { title: 'Reply', state: 'judging' },
    { title: 'Customer email', state: 'delayed', reason: 'Source unavailable; retry pending' },
  ] }, 'live');
  assert.match(html, /1 detected · 2 judging · 1 delayed/);
  for (const text of ['New merge', 'Reply', 'Customer email', 'Source unavailable']) assert.ok(html.includes(text));
  assert.match(html, /LP appears only after scoring/); assert.doesNotMatch(html, /\+\d|predicted|expected LP/);
});

test('unknown network state is never presented as no work; source outages are distinguished', () => {
  assert.match(activityHTML(null), /Updates unavailable/);
  const empty = { counts: { detected: 0, judging: 0, delayed: 0 }, items: [] };
  assert.match(activityHTML(empty, 'live'), /No work processing/);
  assert.match(activityHTML(empty, 'live'), /Source outages may delay detection/);
  assert.doesNotMatch(activityHTML(empty, 'unavailable'), /No work processing/);
  assert.match(activityHTML(empty, 'unavailable'), /status unknown/);
});

test('activity output is escaped and bounded even for a malformed server item', () => {
  const html = activityHTML({ counts: { detected: -3, judging: Infinity, delayed: 3 }, items: [
    ...Array.from({ length: 20 }, () => ({ title: '<script>' + 'x'.repeat(500), state: 'delayed', player: '<img>', reason: '<svg>' })),
    { title: 'bogus state', state: 'scored' },
  ] }, 'live');
  assert.equal((html.match(/<li>/g) ?? []).length, 5);
  assert.doesNotMatch(html, /<script>|<img>|<svg>|bogus state|-3 detected/);
  assert.match(html, /&lt;script&gt;/); assert.ok(html.length < 2500);
});

test('status host is accessible, retains activity on disconnect and deduplicates announcements', () => {
  const previous = globalThis.document;
  let writes = 0;
  const element = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, set innerHTML(v) { this.html = v; writes++; }, remove() { this.removed = true; } };
  globalThis.document = { createElement: () => element };
  try {
    const status = createActivityStatus({ append() {} });
    assert.equal(element.attrs.role, 'status'); assert.equal(element.attrs['aria-live'], 'polite');
    status.update({ counts: { detected: 1 }, items: [{ title: 'Merge detected', state: 'detected' }] });
    status.connection('live'); const before = writes; status.connection('live'); assert.equal(writes, before);
    status.connection('unavailable'); assert.match(element.html, /Merge detected/); assert.match(element.html, /status unknown/);
    status.destroy(); assert.ok(element.removed);
  } finally { globalThis.document = previous; }
});

test('live board refresh never falls back to fixture or clears data on a transient error', async () => {
  let request;
  const board = { players: [], updatedAt: 'now' };
  assert.equal(await loadBoard({ fetchFn: async (url, init) => { request = { url, init }; return { ok: true, json: async () => board }; } }), board);
  assert.equal(request.url, 'api/board'); assert.equal(request.init.cache, 'no-store'); assert.ok(request.init.signal);
  await assert.rejects(loadBoard({ fetchFn: async () => { throw Error('offline'); } }), /not reachable/);
  await assert.rejects(loadBoard({ fetchFn: async () => ({ ok: false, status: 503 }) }), /503/);
});


test('board and activity deadlines abort hung requests and incomplete JSON bodies', async () => {
  const keepAlive = setTimeout(() => {}, 1000);
  const hang = (signal) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(Error('aborted'))));
  try {
    await assert.rejects(loadBoard({ timeoutMs: 10, fetchFn: async (url, { signal }) => hang(signal) }), /not reachable/);
    await assert.rejects(getJson('api/activity', async (url, { signal }) => ({ ok: true, status: 200, json: () => hang(signal) }), { timeoutMs: 10 }), /not reachable/);
  } finally { clearTimeout(keepAlive); }
});
