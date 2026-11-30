// Writes src/data/fixture.json, the offline fixture, from a running server's demo board, so the fixture keeps the
// server's shape: GET /play/api/board?demo=1 and /play/api/me?demo=1.
//   node scripts/gen-fixture.mjs [server origin]    (or: npm run fixture; default http://localhost:3000)
// The demo board belongs to the fictional Northwind Labs (Ada, Ben, Cleo and Dev). /play/api/me needs a session: pass the
// session cookie in RANKED_COOKIE, or the fixture's viewer is the first player.
import { writeFile } from 'node:fs/promises';

const origin = (process.argv[2] || process.env.RANKED_SERVER || 'http://localhost:3000').replace(/\/$/, '');
const headers = { Accept: 'application/json', ...(process.env.RANKED_COOKIE ? { Cookie: process.env.RANKED_COOKIE } : {}) };
const get = async (path) => {
  const res = await fetch(origin + path, { headers });
  if (!res.ok) throw new Error(`GET ${path} answered ${res.status}`);
  return res.json();
};
const board = await get('/play/api/board?demo=1');
const me = await get('/play/api/me?demo=1').catch(() => null);
const player = me?.player ?? board.players[0]?.id ?? null;
const out = new URL('../src/data/fixture.json', import.meta.url);
const fixture = { generated: 'node scripts/gen-fixture.mjs', me: { email: player ? `${player}@northwind.example` : null, player }, board };
await writeFile(out, `${JSON.stringify(fixture)}\n`);
console.log(`wrote ${out.pathname} (${board.players.length} players, ${board.openItems.length} items this week)`);
