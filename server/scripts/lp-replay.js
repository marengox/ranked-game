// Replays the ledger under chosen LP parameters and prints every player's LP, so tuning is evidence-based (F + MMR).
// LP is a pure recompute from the append-only ledger, so nothing is written: this runs the same code the board runs
// (engine/view.js readCareer) against the app's database.
//
//   DATABASE_URL=postgres://... node server/scripts/lp-replay.js
//   --now 2026-11-08T23:00:00Z                         the moment to score up to (the open day's slip is prorated to it)
//   --scale 20 --margin 1.05 --par 22 --mmr-half-life 45 --target-scale 160 --form-span 80 --form-min 0.5 --form-max 2
//   --placement 14 --raid 110                          any rule
//   --days                                             also print each player's per-day table
//   --player ada                                       only that player
// This is an operator tool: it prints the hidden MMR and rank target, which the board never serves.
import { RULES, PLAYERS } from '../src/engine/rules.js';
import { Store } from '../src/engine/store.js';
import { seasonOf, weekOf } from '../src/engine/weeks.js';
import { buildSeason, readCareer } from '../src/engine/view.js';
import { standings, rankTarget } from '../src/engine/scoring.js';

const FLAGS = {
  scale: 'scale', margin: 'margin', par: 'par', 'mmr-half-life': 'mmrHalfLife', 'mmr-daily-cap': 'mmrDailyCap', 'target-scale': 'targetScale', 'form-span': 'formSpan', 'form-min': 'formMin', 'form-max': 'formMax',
  placement: 'placement', raid: 'raid',
};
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
  log(`${info.name} as of ${now.toISOString()}; scale ${rules.scale}, margin ${rules.margin}, par ${rules.par}, mmr half-life ${rules.mmrHalfLife}, target scale ${rules.targetScale}, form ${rules.formMin}-${rules.formMax} over ${rules.formSpan}, placement ${rules.placement}, raid ${rules.raid}`);
  for (const p of ranked) {
    if (player && p.id !== player) continue;
    const last = p.days.at(-1);
    const hidden = last?.mmr == null ? 'mmr -' : `mmr ${f1(last.mmr)}  target ${f1(rankTarget(last.mmr, rules))}`;
    log(`${String(p.place)}. ${p.name.padEnd(5)} ${f1(p.rating).padStart(6)} LP  ${p.rankName}${p.placing ? ' (placing)' : ''}   ${p.events.length} events   ${hidden}`);
  }
  if (days) {
    for (const p of ranked) {
      if (player && p.id !== player) continue;
      log(`\n${p.name}\n  day         events  points   gain    slip     net      LP     mmr`);
      for (const d of p.days) {
        log(`  ${d.day}${d.open ? '*' : ' '} ${String(d.n).padStart(6)} ${String(d.points).padStart(7)} ${signed(d.gain).padStart(6)} ${signed(d.slip).padStart(7)} ${signed(d.delta).padStart(7)} ${f1(d.lp).padStart(7)} ${(d.mmr == null ? '-' : f1(d.mmr)).padStart(7)}${d.placing ? '  placing' : ''}${d.raid ? `  raid +${d.raid}` : ''}`);
      }
    }
    log('\n* the open day, slip prorated to the moment');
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
