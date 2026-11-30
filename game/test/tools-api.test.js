// The tools' API client: paths, methods and bodies match the server's game API (server/src/game/); demo reads carry ?demo=1. Read only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, ApiError } from '../src/hud/tools/api.js';

function fake(reply = () => ({ ok: true, status: 200, body: { ok: true } })) {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined });
    const r = reply(url, init);
    return { ok: r.ok, status: r.status, json: async () => r.body };
  };
  return { calls, fetchFn };
}

test('reads: board and a player week, with ?demo=1 only on demo data', async () => {
  const live = fake(), demo = fake();
  const a = createApi({ fetchFn: live.fetchFn }), d = createApi({ demo: true, fetchFn: demo.fetchFn });
  await a.board(); await a.week('cleo', '2026-11-20');
  await d.board(); await d.week('ada', '2026-11-13');
  assert.deepEqual(live.calls.map((c) => c.url), ['api/board', 'api/players/cleo/week?week=2026-11-20']);
  assert.deepEqual(demo.calls.map((c) => c.url), ['api/board?demo=1', 'api/players/ada/week?demo=1&week=2026-11-13']);
});

test('the tools only read: no write method, no player write endpoint is called', async () => {
  const { calls, fetchFn } = fake();
  const api = createApi({ demo: true, fetchFn });
  await api.board(); await api.week('cleo', '2026-11-20');
  assert.ok(calls.every((c) => c.method === 'GET'));
  assert.deepEqual(Object.keys(api).sort(), ['board', 'demo', 'week']);
});

test("errors carry the server's own words and status; an unreachable server says so", async () => {
  const refused = createApi({ fetchFn: fake(() => ({ ok: false, status: 403, body: { ok: false, error: 'A teammate has to make this call' } })).fetchFn });
  await assert.rejects(refused.board(), (e) => e instanceof ApiError && e.status === 403 && e.message === 'A teammate has to make this call');
  const plain = createApi({ fetchFn: fake(() => ({ ok: false, status: 500, body: {} })).fetchFn });
  await assert.rejects(plain.board(), /answered 500/);
  const down = createApi({ fetchFn: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down.board(), (e) => e.status === 0 && /not reachable/.test(e.message));
});


test('hung work-detail requests abort at the configured deadline', async () => {
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    const api = createApi({ timeoutMs: 10, fetchFn: async (url, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(Error('aborted')))) });
    await assert.rejects(api.week('ben', '2026-11-13'), /not reachable/);
  } finally { clearTimeout(keepAlive); }
});
