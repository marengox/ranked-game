// The game's server side: what each player owns (grants), wears (loadouts), has looked at (seen), looks like
// (appearances), their home and its guestbook, kept in
// Postgres (or in memory for demo data) and changed only through the action pipeline (actions.js).
//
//   createGame({ db, board, launchWeek, now, log, registry, freshMs, onHomeChanged }) -> {
//     state(me)          -> { launchWeek, version, me, inventory, loadouts, appearances, portraits, locations, seen }   (what GET api/game answers)
//     portrait(player)   -> { look, sha, png: Buffer, version } | null   (what GET api/portraits/<player>.png serves)
//     home(owner, me)    -> { home, version, guestbook, earned, me, gameVersion }   (what GET api/home/<owner> answers)
//     settle(owner)      -> runs the trophy pass for one player: earned trophies never placed get a 'home.trophies' event
//     version()          -> the current game version (cheap: one row)
//     act(actor, request)-> { event, version, duplicate?, noop? }                    (one action, see runAction)
//     refreshGrants()    -> { granted }   computeInventory on the board, every new grant stored as a 'grant' event
//     ensureFresh()      -> runs refreshGrants if the last pass is older than freshMs (errors are logged, not thrown)
//   }
// Grants are stored, never recomputed on read: a stored grant survives the season rollover, a rule or catalog change,
// and a retroactive change to a closed week. The pass runs after every hourly sync and, at most every freshMs, before
// a read, so a week that just closed shows its rewards without waiting for the sync.
import { createHash } from 'node:crypto';
import { PLAYERS } from '../engine/rules.js';
import { firstScoredClose } from '../engine/weeks.js';
import { ACTIONS, SYSTEM, runAction, holdingsOf } from './actions.js';
import { MemoryGameStore } from './memory-store.js';
import {
  computeInventory, launchWeekOf, GAME_LAUNCH_WEEK, ITEMS, DEFAULT_ITEMS, itemById, resolveLoadout,
  validateAppearance, defaultAppearance, defaultHome, sanitizeHome, GUESTBOOK, trophiesOf, locationsOf, DEMO_LOCATIONS,
} from './shared.js';

export { ACTIONS, SYSTEM, runAction, replay } from './actions.js';
export { MemoryGameStore } from './memory-store.js';
export { PgGameStore } from './pg-store.js';

const catalogIndex = new Map(ITEMS.map((item, i) => [item.id, i]));
// Changes when the catalog does, so a deploy that adds or reorders items invalidates every client's copy.
export const CATALOG_TAG = createHash('sha256').update(ITEMS.map((i) => `${i.id}:${i.slot}:${i.rarity}`).join(',')).digest('hex').slice(0, 8);

// The first weekly close that can grant: the setting game.launchWeek (YYYY-MM-DD), else the first week of the first
// season, else the shared fallback (everything grants).
export function launchWeekFrom(value = '') {
  const text = String(value ?? '').trim();
  if (!text) return firstScoredClose() ?? GAME_LAUNCH_WEEK;
  const day = new Date(`${text}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== text) {
    throw new Error('game.launchWeek must be a date, YYYY-MM-DD');
  }
  return text;
}

// A stored appearance, validated again (an option removed from the catalog falls back to the default look).
function lookOf(player, stored) {
  if (!stored) return defaultAppearance(player);
  try { return validateAppearance(stored, defaultAppearance(player)); } catch { return defaultAppearance(player); }
}

// Pure: the stored rows -> the GET api/game payload. Inventory: defaults first, then grants by week and catalog
// order (computeInventory's order). Unknown item ids (an item removed from the catalog) are left out.
// portraits: which look each stored portrait shows ({ look, version }), so a client can tell its own is stale; the pictures
// are served by GET api/portraits/<player>.png, not here.
// locations: every player's rounded place ({ lat, lon }, one decimal) or null until they have posted one; it places the heroes on the stage and
// is never shown as text. Only the coordinates are served: not where they came from, nor when.
// ids: the players to describe (default: every active player).
export function gameState({ launchWeek, version, me = null, grants, choices, seen = [], appearances = [], portraits = [], locations = [], ids = PLAYERS.map((p) => p.id) }) {
  const inventory = {}, loadouts = {}, looks = {}, shots = {};
  for (const id of ids) {
    const earned = grants.filter((g) => g.player === id && itemById(g.item))
      .sort((a, b) => a.week.localeCompare(b.week) || catalogIndex.get(a.item) - catalogIndex.get(b.item))
      .map((g) => ({ item: g.item, week: g.week, reason: g.reason }));
    inventory[id] = [...DEFAULT_ITEMS.map((i) => ({ item: i.id, week: null, reason: 'default' })), ...earned];
    const mine = Object.fromEntries(choices.filter((c) => c.player === id).map((c) => [c.slot, c.item]));
    loadouts[id] = resolveLoadout(mine, inventory[id]);
    looks[id] = lookOf(id, appearances.find((a) => a.player === id)?.appearance);
    const shot = portraits.find((p) => p.player === id);
    if (shot) shots[id] = { look: shot.look, version: shot.version };
  }
  const places = locationsOf(ids, Object.fromEntries(locations.map((l) => [l.player, l])));
  return { launchWeek, version, me, inventory, loadouts, appearances: looks, portraits: shots, locations: places, seen: me ? seen.filter((i) => itemById(i)) : [] };
}

export function createGame({ db, board, launchWeek = GAME_LAUNCH_WEEK, now = () => new Date(), log = () => {}, registry = ACTIONS, freshMs = 5 * 60_000, seed = null, playerIds = () => PLAYERS.map((p) => p.id), onHomeChanged }) {
  // launchWeek: a date, or a function returning the current one (it follows the game.launchWeek setting).
  const launchWeekNow = typeof launchWeek === 'function' ? launchWeek : () => launchWeek;
  const playerSet = { has: (id) => playerIds().includes(id) };
  // One write at a time in this process (the database's head lock covers other processes).
  let queue = Promise.resolve();
  const serial = (work) => { const run = queue.then(work, work); queue = run.catch(() => {}); return run; };
  let lastPass = -Infinity, passing = null, readable = null;
  // seed(act): optional first writes (the demo game's locations), done before the first read, through the same action pipeline.
  const run = async (actor, request) => {
    const result = await runAction(db, registry, { ...request, actor }, { now: now(), players: playerSet });
    // The transaction has committed. A retry can return an older event, not a new layout.
    const { event, duplicate } = result;
    if (!duplicate && (event?.type === 'home.set' || event?.type === 'home.trophies')) {
      onHomeChanged?.(event.player, { home: event.payload.home, version: event.version });
    }
    return result;
  };
  const act = (actor, request) => serial(() => run(actor, request));
  const seeded = seed ? serial(() => seed(run)).catch((error) => log('ranked_game_seed_failed', { error: error.message })) : null;

  async function grantPass() {
    const inventory = computeInventory(await board(), { launchWeek: launchWeekNow() });
    const grants = await db.grants();
    const have = new Set(grants.map((g) => `${g.player}|${g.item}`));
    const todo = Object.entries(inventory).filter(([player]) => playerSet.has(player)).flatMap(([player, list]) => list.filter((g) => g.week !== null && !have.has(`${player}|${g.item}`)).map((g) => ({ player, ...g })))
      .sort((a, b) => a.week.localeCompare(b.week) || a.player.localeCompare(b.player) || catalogIndex.get(a.item) - catalogIndex.get(b.item));
    let granted = 0;
    for (const g of todo) {
      const result = await run(SYSTEM, { type: 'grant', key: `grant:${g.player}:${g.item}`, payload: { ...g, launchWeek: launchWeekNow() } });
      if (result.event && !result.duplicate) granted += 1;
    }
    await trophyPass(playerIds(), grants.concat(todo));
    lastPass = Date.now();
    return { granted };
  }
  // Every earned trophy that was never placed in its owner's home is placed (one 'home.trophies' event each, key
  // trophy:<player>:<trophy>, so a second pass places nothing twice). A trophy the owner put away is never put back.
  async function trophyPass(players, grants) {
    const byPlayer = new Map();
    for (const g of grants) {
      if (!byPlayer.has(g.player)) byPlayer.set(g.player, []);
      byPlayer.get(g.player).push(g);
    }
    const homes = new Map((players.length === 1 ? [await db.home(players[0])].filter(Boolean) : await db.homes())
      .map((h) => [h.player, h]));
    let placed = 0;
    for (const player of players) {
      const earned = trophiesOf(byPlayer.get(player));
      const state = homes.get(player);
      const ever = new Set([...(state?.placed ?? []), ...(state?.home.objects ?? []).filter((o) => o.kind === 'trophy').map((o) => o.ref)]);
      for (const trophy of earned.filter((id) => !ever.has(id))) {
        const result = await run(SYSTEM, { type: 'home.trophies', key: `trophy:${player}:${trophy}`, payload: { player, trophy } });
        if (result.event && !result.duplicate) placed += 1;
      }
    }
    return placed;
  }
  const refreshGrants = () => serial(grantPass);
  async function ensureFresh() {
    if (Date.now() - lastPass < freshMs) return;
    // An empty install needs its first inventory. A persisted inventory can be served
    // while one shared refresh runs; its new game version invalidates stale readers.
    readable ??= db.hasGrants().catch(() => false); // on probe failure use the guarded initial refresh
    const staleAvailable = await readable;
    passing ??= refreshGrants().catch((error) => { lastPass = Date.now(); log('ranked_game_grants_failed', { error: error.message }); }).finally(() => { passing = null; readable = null; });
    if (!staleAvailable) await passing;
  }
  async function state(me = null) {
    await seeded;
    const version = await db.head(); // read first: the rows below are at least this new
    const [grants, choices, seen, appearances, portraits, locations] = await Promise.all([db.grants(), db.choices(), me ? db.seen(me) : [], db.appearances(), db.portraits(), db.locations()]);
    return gameState({ launchWeek: launchWeekNow(), version, me, grants, choices, seen, appearances, portraits, locations, ids: playerIds() });
  }
  const settle = (owner) => serial(async () => trophyPass([owner], await db.grants()));
  async function home(owner, me = null) {
    const gameVersion = await db.head();
    const [state, guestbook, { earned }] = await Promise.all([db.home(owner), db.guestbook(owner, { limit: GUESTBOOK.shown }), holdingsOf(db, owner)]);
    return {
      home: state ? sanitizeHome(state.home) : defaultHome(), version: state?.version ?? 0,
      guestbook: guestbook.map(({ id, by, text, at }) => ({ id, by, text, at })), earned, me, gameVersion,
    };
  }
  return {
    get launchWeek() { return launchWeekNow(); }, db, state, home, portrait: (player) => db.portrait(player), settle, ensureFresh, refreshGrants,
    version: () => db.head(),
    act,
  };
}

// Demo data and no database: an in-memory game seeded from the demo board, launch week = its first week.
export function createDemoGame({ demoBoard, log, now } = {}) {
  // The demo players' places (DEMO_LOCATIONS): posted as the players' own 'location' actions.
  const seed = async (act) => { for (const [player, place] of Object.entries(DEMO_LOCATIONS)) await act(player, { type: 'location', key: 'demo-location', payload: { ...place, source: 'zone' } }); };
  // The demo board is fixed for the life of a demo game, and building it runs the whole scoring: build it once.
  let built = null;
  const board = () => (built ??= demoBoard());
  return createGame({ db: new MemoryGameStore(), board: async () => board(), launchWeek: launchWeekOf(board(), { preview: true }), log, now, freshMs: Infinity, seed, playerIds: () => board().players.map((p) => p.id) });
}
