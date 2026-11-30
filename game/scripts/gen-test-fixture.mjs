// Regenerates test/fixtures/demo-board.json from a running server's demo board (GET /play/api/board?demo=1).
//   node test/fixtures/generate.js [server origin]     (default http://localhost:3000)
// The demo board is deterministic (fixed dates), so the fixture only changes when the server's demo or rules change.
import { writeFileSync } from 'node:fs';

const origin = (process.argv[2] || process.env.RANKED_SERVER || 'http://localhost:3000').replace(/\/$/, '');
const res = await fetch(`${origin}/play/api/board?demo=1`, { headers: { Accept: 'application/json' } });
if (!res.ok) throw new Error(`the server answered ${res.status}`);
const out = new URL('./demo-board.json', import.meta.url);
writeFileSync(out, JSON.stringify(await res.json(), null, 2) + '\n');
console.log('wrote', out.pathname);
