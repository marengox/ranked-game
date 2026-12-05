// Replays the ledger under chosen LP parameters and prints every player's LP, so tuning is evidence-based (PvP: the
// daily MMR-weighted duels).
// LP is a pure recompute from the append-only ledger, so nothing is written: this runs the same code the board runs
// (engine/view.js readCareer) against the app's database.
//
//   DATABASE_URL=postgres://... node server/scripts/lp-replay.js
//   --now 2026-11-08T23:00:00Z                         the moment to score up to (the open day has no close line yet)
//   --scale 10.4 --par 60 --loss 0.5 --k 0.5           any rule (scale and par are the duels' s and p, loss the loss weight,
//   --mmr-scale 60 --placement 14 --raid 110            k the MMR effect on stakes)
//   --days                                             also print each player's per-day table
//   --player ada                                       only that player
// This is an operator tool: it prints the hidden points and median, which the board never serves.
import { RULES, PLAYERS } from '../src/engine/rules.js';
import { Store } from '../src/engine/store.js';
import { seasonOf, weekOf } from '../src/engine/weeks.js';
import { buildSeason, readCareer } from '../src/engine/view.js';
import { standings } from '../src/engine/scoring.js';

const FLAGS = { scale: 'scale', par: 'par', loss: 'duelLossWeight', k: 'duelK', 'mmr-scale': 'mmrScale', placement: 'placement', raid: 'raid' };
export function parseArgs(argv) {
  const out = { now: null, days: false, player: null, set: {} };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--days') out.days = true;
    else if (arg === '--now' || arg === '--player') out[arg.slice(2)] = argv[++i];
    else if (arg.startsWith('--') && arg.slice(2) in FLAGS) {
      const value = Number(argv[++i]);
      if (!Number.isFinite(value)) throw new Error(`${arg} needs a number`);
      out.set[FLAGS[arg.slice(2)]] = value;
    } else throw new Error(`Unknown argument ${arg}`);
  }
  return out;
}
export const rulesFrom = (set) => ({ ...RULES, ...set });

const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
const signed = (x) => (x >= 0 ? '+' : '') + f1(x);
export async function replay({ store, now, rules, days = false, player = null, log = console.log }) {
  const { players: all } = await readCareer(store, now, { rules });
  const info = seasonOf(weekOf(now));
  if (!info) { log('The moment is outside every season.'); return []; }
  const ranked = standings(buildSeason({ career: all, seasonInfo: info }));
  log(`${info.name} as of ${now.toISOString()}; scale ${rules.scale}, par ${rules.par}, loss ${rules.duelLossWeight}, k ${rules.duelK}, mmr scale ${rules.mmrScale}, placement ${rules.placement}, raid ${rules.raid}`);
  for (const p of ranked) {
    if (player && p.id !== player) continue;
    log(`${String(p.place)}. ${p.name.padEnd(5)} ${f1(p.rating).padStart(6)} LP  ${p.rankName}${p.placing ? ' (placing)' : ''}   ${p.events.length} events`);
  }
  if (days) {
    for (const p of ranked) {
      if (player && p.id !== player) continue;
      log(`\n${p.name}\n  day         events  points  median   gain   close     net      LP`);
      for (const d of p.days) {
        log(`  ${d.day}${d.open ? '*' : ' '} ${String(d.n).padStart(6)} ${String(d.points).padStart(7)} ${f1(d.median).padStart(7)} ${signed(d.gain).padStart(6)} ${signed(d.close).padStart(7)} ${signed(d.delta).padStart(7)} ${f1(d.lp).padStart(7)}${d.placing ? '  placing' : ''}${d.raid ? `  raid +${d.raid}` : ''}`);
      }
    }
    log('\n* the open day: no close line yet');
  }
  return ranked.map((p) => ({ id: p.id, lp: p.rating }));
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const args = parseArgs(process.argv.slice(2));
  const { openDatabase } = await import('../src/core/db.js');
  const { loadEngine } = await import('../src/engine/config.js');
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL');
  const db = await openDatabase(process.env.DATABASE_URL);
  await loadEngine(db);
  if (args.player && !PLAYERS.some((p) => p.id === args.player)) throw new Error(`No such player ${args.player}`);
  const now = args.now ? new Date(args.now) : new Date();
  if (Number.isNaN(now.getTime())) throw new Error('--now is not a date');
  await replay({ store: new Store(db), now, rules: rulesFrom(args.set), days: args.days, player: args.player });
  await db.close();
}
