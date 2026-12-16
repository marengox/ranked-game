// The game's action pipeline. Every change to game state is an action, and goes the same way:
//
//   parse (shape, catalog, own character)  ->  lock the game head  ->  idempotency key  ->  version guard
//   ->  weekly limit  ->  plan (ownership; null = nothing would change)  ->  append the event  ->  apply it to the
//   derived tables  ->  bump the head
//
// all in one transaction. The event log (game_events) is the record; grants, loadouts, seen markers, appearances, homes and guestbooks are
// derived from it, and replay() rebuilds them from the events alone. A new action type is one more entry in ACTIONS.
// Actions only ever see the game tables (the db object below): none can touch the ledger, LP or the season score.
import { fail } from '../engine/store.js';
import { PLAYERS } from '../engine/rules.js';
import { weekOf } from '../engine/weeks.js';
import { parsePortrait, parseLook } from './portrait.js';
import {
  SLOT_IDS, DEFAULT_ITEMS, itemById, validateAppearance, defaultAppearance, appearanceKey, trophiesOf, TROPHIES,
  defaultHome, sanitizeHome, settleHome, checkHomeSet, describeHomeErrors, normalizeGuestbookText, GUESTBOOK,
  LOCATION_SOURCES, LOCATIONS_PER_WEEK, cleanLocation,
} from './shared.js';

export const SYSTEM = 'system';
// Read live: players come from the database (engine/config.js).
const PLAYER_IDS = { has: (id) => PLAYERS.some((p) => p.id === id) };
const DEFAULT_IDS = new Set(DEFAULT_ITEMS.map((i) => i.id));
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KEY = /^[\w:.-]{1,120}$/;
const refuse = (status, message, code) => Object.assign(fail(status, message), code ? { code } : {});
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Owning an item: the defaults always, anything else only as a stored grant.
export const owns = async (db, player, item) => DEFAULT_IDS.has(item) || db.hasGrant(player, item);

// What a player owns and which trophies they have earned, from the stored grants (defaults always owned).
export async function holdingsOf(db, player) {
  const items = [...DEFAULT_IDS, ...(await db.grants()).filter((g) => g.player === player && itemById(g.item)).map((g) => g.item)];
  return { owned: new Set(items), earned: trophiesOf(items.map((item) => ({ item }))) };
}
const homeKey = (home) => JSON.stringify(sanitizeHome(home));
const DAY_MS = 24 * 60 * 60 * 1000;

// An action type:
//   type, versions        name and the payload versions it accepts (a request names one as `v`, default 1)
//   by                    'player' (over HTTP, the actor is the signed-in player) or 'system' (the server itself)
//   parse(payload, ctx)   -> the clean payload, or throws 400/403. No database.
//   subject(payload, ctx) -> the player whose state changes
//   guard(db, ctx)        optional: the version of the state this action changes. A request with baseVersion below it
//                         was made on a stale view and is refused (409, code "stale"): optimistic concurrency.
//   staleMessage          optional: the 409 "stale" text, when "your character" is not what changed
//   requireBase           optional: a request without baseVersion is refused (400, code "bad_version"): the action
//                         overwrites a whole document (home.set), so it must say which version it was based on.
//   perWeek               optional: at most this many per actor per open week (429, code "limit").
//   plan(db, payload, ctx)-> the payload to record, or null when nothing would change (no event, no new version).
//                         Ownership and other state checks go here (409).
//   apply(db, event)      writes the derived state. Reads only the event, so replay() can rebuild state from the log.
// ctx = { actor, week, at }: who acts, the open week (closing Friday) and the time.
export const ACTIONS = new Map([
  ['grant', {
    type: 'grant', versions: [1], by: 'system',
    parse(p, { players }) {
      if (!isObject(p)) throw refuse(400, 'A grant needs a payload');
      if (!players.has(p.player)) throw refuse(400, 'Unknown player');
      const item = itemById(p.item);
      if (!item || DEFAULT_IDS.has(item.id)) throw refuse(400, 'Unknown item');
      if (!DATE.test(String(p.week ?? ''))) throw refuse(400, 'A grant needs its week');
      return { player: p.player, item: item.id, week: p.week, reason: String(p.reason ?? '').slice(0, 200), launchWeek: p.launchWeek ?? null };
    },
    subject: (p) => p.player,
    plan: async (db, p) => (await db.hasGrant(p.player, p.item) ? null : p),
    apply: (db, e) => db.insertGrant({ player: e.payload.player, item: e.payload.item, week: e.payload.week, reason: e.payload.reason, version: e.version, at: e.at }),
  }],
  ['equip', {
    type: 'equip', versions: [1], by: 'player',
    parse(p, { actor }) {
      if (!isObject(p)) throw refuse(400, 'Say which slot and which item');
      if (p.player != null && p.player !== actor) throw refuse(403, 'You can only dress your own character', 'not_yours');
      if (!SLOT_IDS.includes(p.slot)) throw refuse(400, 'Unknown slot', 'bad_slot');
      if (p.item === null) return { slot: p.slot, item: null };
      const item = typeof p.item === 'string' ? itemById(p.item) : null;
      if (!item) throw refuse(400, 'Unknown item', 'bad_item');
      if (item.slot !== p.slot) throw refuse(400, 'That item does not go in this slot', 'wrong_slot');
      return { slot: p.slot, item: item.id };
    },
    subject: (p, { actor }) => actor,
    guard: (db, { actor }) => db.loadoutVersion(actor),
    async plan(db, p, { actor }) {
      if (p.item !== null && !(await owns(db, actor, p.item))) throw refuse(409, 'You do not own that item', 'not_owned');
      const current = (await db.choices(actor)).find((c) => c.slot === p.slot);
      return current && current.item === p.item ? null : p;
    },
    apply: (db, e) => db.setChoice({ player: e.player, slot: e.payload.slot, item: e.payload.item, version: e.version, at: e.at }),
  }],
  ['seen', {
    type: 'seen', versions: [1], by: 'player',
    parse(p) {
      if (!isObject(p) || !Array.isArray(p.items) || !p.items.length || p.items.length > 200) throw refuse(400, 'Say which items you have seen');
      for (const id of p.items) if (!itemById(id)) throw refuse(400, 'Unknown item', 'bad_item');
      return { items: [...new Set(p.items)] };
    },
    subject: (p, { actor }) => actor,
    // Items you do not own (yet) or have already seen are dropped; nothing left means nothing to record.
    async plan(db, p, { actor }) {
      const already = new Set(await db.seen(actor));
      const items = [];
      for (const id of p.items) if (!DEFAULT_IDS.has(id) && !already.has(id) && (await db.hasGrant(actor, id))) items.push(id);
      return items.length ? { items } : null;
    },
    apply: (db, e) => db.addSeen({ player: e.player, items: e.payload.items, version: e.version, at: e.at }),
  }],
  // Your own look: the whole appearance (appearance.js), validated and normalized. Missing fields take the player's
  // default, so send all of them. Guarded by the appearance's own version.
  ['appearance', {
    type: 'appearance', versions: [1], by: 'player',
    parse(p, { actor }) {
      if (!isObject(p) || !isObject(p.appearance)) throw refuse(400, 'Send your appearance', 'bad_appearance');
      if (p.player != null && p.player !== actor) throw refuse(403, 'You can only change your own character', 'not_yours');
      try { return { appearance: validateAppearance(p.appearance, defaultAppearance(actor)) }; } catch (error) {
        throw Object.assign(refuse(400, error.message, 'bad_appearance'), { field: error.field ?? null });
      }
    },
    subject: (p, { actor }) => actor,
    guard: (db, { actor }) => db.appearanceVersion(actor),
    async plan(db, p, { actor }) {
      const current = (await db.appearance(actor))?.appearance ?? defaultAppearance(actor);
      return appearanceKey(current) === appearanceKey(p.appearance) ? null : p;
    },
    apply: (db, e) => db.setAppearance({ player: e.player, appearance: e.payload.appearance, version: e.version, at: e.at }),
  }],
  // Your portrait: the PNG of your character's head that your game rendered (src/scene/portrait.js), for the dashboards'
  // Ranked row (GET api/portraits/<player>.png). { look, png }: look is the client's key for what the picture shows (gear and
  // appearance), png is base64. Own player only, PNG only, small (portrait.js). Posting the picture the server already has
  // changes nothing. The event keeps the picture, so replay() rebuilds the table; GET api/game/events leaves it out.
  ['portrait', {
    type: 'portrait', versions: [1], by: 'player', perWeek: 200,
    parse(p, { actor }) {
      if (!isObject(p)) throw refuse(400, 'Send your portrait', 'bad_portrait');
      if (p.player != null && p.player !== actor) throw refuse(403, 'You can only post your own portrait', 'not_yours');
      const { png, sha, bytes, width, height } = parsePortrait(p.png);
      return { look: parseLook(p.look), png: png.toString('base64'), sha, bytes, width, height };
    },
    subject: (p, { actor }) => actor,
    async plan(db, p, { actor }) {
      const current = await db.portrait(actor);
      return current && current.look === p.look && current.sha === p.sha ? null : p;
    },
    apply: (db, e) => db.setPortrait({ player: e.player, look: e.payload.look, png: Buffer.from(e.payload.png, 'base64'), sha: e.payload.sha, version: e.version, at: e.at }),
  }],
  // Where you are: { lat, lon, source }, the coordinates rounded to one decimal (about 10 km), source 'geo' (the browser's position) or
  // 'zone' (a city for its time zone). Own player only, the latest one wins, the same place again changes nothing (no event). It places your
  // hero on the stage and gives the viewer's weather; it is never shown as text (the design notes "Locations").
  ['location', {
    type: 'location', versions: [1], by: 'player', perWeek: LOCATIONS_PER_WEEK,
    parse(p, { actor }) {
      if (!isObject(p)) throw refuse(400, 'Send your place as { lat, lon, source }', 'bad_location');
      if (p.player != null && p.player !== actor) throw refuse(403, 'You can only post your own location', 'not_yours');
      const place = cleanLocation(p);
      if (!place) throw refuse(400, 'lat must be -90 to 90 and lon -180 to 180', 'bad_location');
      if (!LOCATION_SOURCES.includes(p.source)) throw refuse(400, `source is one of ${LOCATION_SOURCES.join(', ')}`, 'bad_location');
      return { ...place, source: p.source };
    },
    subject: (p, { actor }) => actor,
    async plan(db, p, { actor }) {
      const current = await db.location(actor);
      return current && current.lat === p.lat && current.lon === p.lon ? null : p;
    },
    apply: (db, e) => db.setLocation({ player: e.player, lat: e.payload.lat, lon: e.payload.lon, source: e.payload.source, version: e.version, at: e.at }),
  }],
  // Your home, whole: validated with your items and earned trophies (checkHomeSet, shared with the client's offline
  // fallback). baseVersion is required and is the home's version (an unsaved home is version 0): another tab, or a
  // trophy placed meanwhile, makes it stale (409), so a save never overwrites what it has not seen.
  ['home.set', {
    type: 'home.set', versions: [1], by: 'player', requireBase: true,
    staleMessage: 'Your home changed somewhere else (another tab, or a new trophy). Here is the latest; apply your edit again.',
    parse(p, { actor }) {
      if (!isObject(p) || !isObject(p.home)) throw refuse(400, 'Send your home', 'bad_home');
      if (p.owner != null && p.owner !== actor) throw refuse(403, 'Only the owner can change a home', 'not_yours');
      return { home: p.home };
    },
    subject: (p, { actor }) => actor,
    guard: (db, { actor }) => db.homeVersion(actor),
    async plan(db, p, { actor }) {
      const state = await db.home(actor), { owned, earned } = await holdingsOf(db, actor);
      const checked = checkHomeSet(p.home, { owned, earned, placed: state?.placed ?? [], previous: state?.home });
      if (!checked.ok) throw Object.assign(refuse(400, describeHomeErrors(checked.errors), 'bad_home'), { errors: checked.errors });
      const before = state?.placed ?? [];
      if (homeKey(checked.home) === homeKey(state?.home ?? defaultHome()) && checked.placed.length === before.length && checked.placed.every((id) => before.includes(id))) return null;
      return { home: checked.home, placed: checked.placed };
    },
    apply: (db, e) => db.setHome({ player: e.player, home: e.payload.home, placed: e.payload.placed, version: e.version, at: e.at }),
  }],
  // The server placing an earned trophy in its owner's home, once (a trophy that was ever placed, by the owner or by
  // this action, is not placed again). Key: trophy:<player>:<trophy>. Run after the grant pass and before a home is read.
  ['home.trophies', {
    type: 'home.trophies', versions: [1], by: 'system',
    parse(p, { players }) {
      if (!isObject(p) || !players.has(p.player)) throw refuse(400, 'Unknown player');
      if (!TROPHIES.some((t) => t.id === p.trophy)) throw refuse(400, 'Unknown trophy');
      return { player: p.player, trophy: p.trophy };
    },
    subject: (p) => p.player,
    async plan(db, p) {
      const state = await db.home(p.player);
      if (!(await holdingsOf(db, p.player)).earned.includes(p.trophy)) return null;
      const settled = settleHome({ home: state ? sanitizeHome(state.home) : defaultHome(), placed: state?.placed ?? [] }, [p.trophy]);
      return settled.added.length ? { player: p.player, trophy: p.trophy, home: settled.home, placed: settled.placed } : null;
    },
    apply: (db, e) => db.setHome({ player: e.player, home: e.payload.home, placed: e.payload.placed, version: e.version, at: e.at }),
  }],
  // Signing someone else's guestbook: { host, text }. At most GUESTBOOK.perDay per host in any 24 hours (counted on
  // the log, so deleting entries does not reset it) and 30 a week in all. The entry's id is the event's version.
  ['guestbook.sign', {
    type: 'guestbook.sign', versions: [1], by: 'player', perWeek: 30,
    parse(p, { players }) {
      if (!isObject(p) || !players.has(p.host)) throw refuse(400, 'Whose guestbook?', 'bad_host');
      try { return { host: p.host, text: normalizeGuestbookText(p.text) }; } catch (error) { throw refuse(400, error.message, 'bad_text'); }
    },
    subject: (p) => p.host,
    async plan(db, p, { actor, at }) {
      if (p.host === actor) throw refuse(409, 'You cannot sign your own guestbook', 'own_home');
      const since = new Date(Date.parse(at) - DAY_MS).toISOString();
      if (await db.countSigns({ actor, host: p.host, since }) >= GUESTBOOK.perDay) {
        throw refuse(429, `You can sign the same guestbook ${GUESTBOOK.perDay} times a day`, 'limit');
      }
      return p;
    },
    apply: (db, e) => db.addGuestbook({ host: e.payload.host, by: e.actor, text: e.payload.text, version: e.version, at: e.at }),
  }],
  // The host deleting an entry from their own guestbook: { entry } (the entry's id). An entry that is already gone is a no-op.
  ['guestbook.delete', {
    type: 'guestbook.delete', versions: [1], by: 'player',
    parse(p) {
      const id = isObject(p) ? p.entry : null;
      if (!Number.isInteger(id) || id < 1) throw refuse(400, 'Which entry?', 'bad_entry');
      return { entry: id };
    },
    subject: (p, { actor }) => actor,
    async plan(db, p, { actor }) {
      const entry = await db.guestbookEntry(p.entry);
      if (!entry) return null;
      if (entry.host !== actor) throw refuse(403, 'Only the host can delete entries from their guestbook', 'not_yours');
      return { entry: p.entry, host: actor };
    },
    apply: (db, e) => db.removeGuestbook(e.payload.entry),
  }],
]);

// Run one action. request = { actor, type, v = 1, key, baseVersion, payload }; store has tx(work) giving a game db.
// -> { event, version, subject, duplicate?, noop? } (subject: whose state the action is about). Throws fail(status, message) with a `code` for anything refused.
// players: who counts as a player in this game (default: the company's active players; the demo game passes its own).
export async function runAction(store, registry, request, { now = new Date(), players = PLAYER_IDS } = {}) {
  const { actor, type, v = 1, key = null, baseVersion = null, payload } = request;
  const def = registry.get(type);
  const isPlayer = players.has(actor);
  if (!def || (def.by === 'system' && actor !== SYSTEM)) throw refuse(400, `Unknown action "${String(type).slice(0, 40)}"`, 'bad_action');
  if (def.by === 'player' && !isPlayer) throw refuse(403, 'Only players can do that', 'not_a_player');
  if (!(def.versions ?? [1]).includes(v)) throw refuse(400, `Action "${type}" does not accept version ${String(v).slice(0, 10)}`, 'bad_version');
  if (key !== null && (typeof key !== 'string' || !KEY.test(key))) throw refuse(400, 'An action key is 1 to 120 letters, digits, ":", "." or "-"', 'bad_key');
  if (baseVersion !== null && !(Number.isInteger(baseVersion) && baseVersion >= 0)) throw refuse(400, 'baseVersion must be a version number', 'bad_version');
  if (def.requireBase && baseVersion === null) throw refuse(400, `Action "${type}" needs the version it is based on (baseVersion)`, 'bad_version');
  const at = new Date(now);
  const ctx = { actor, week: weekOf(at), at: at.toISOString(), players };
  const clean = def.parse(payload, ctx);
  // A player's key is their own; the system's keys (grant:<player>:<item>) cannot be reached from outside.
  const fullKey = key === null ? null : isPlayer ? `${actor}:${key}` : key;

  return store.tx(async (db) => {
    const head = await db.lockHead(); // serialises every game write, so versions are gap-free and in commit order
    if (fullKey) {
      const prior = await db.eventByKey(fullKey);
      if (prior) {
        if (prior.type !== type || prior.actor !== actor) throw refuse(409, 'That action key was already used for something else', 'key_reused');
        return { duplicate: true, event: prior, version: head, subject: prior.player };
      }
    }
    if (def.guard && baseVersion !== null && (await def.guard(db, ctx)) > baseVersion) {
      throw refuse(409, def.staleMessage ?? 'Your character changed somewhere else (another tab or device). Here is the latest; try again.', 'stale');
    }
    if (def.perWeek && (await db.countEvents({ actor, type, week: ctx.week })) >= def.perWeek) {
      throw refuse(429, `That can only be done ${def.perWeek} time${def.perWeek === 1 ? '' : 's'} a week`, 'limit');
    }
    const planned = await def.plan(db, clean, ctx);
    if (planned === null) return { noop: true, event: null, version: head, subject: def.subject(clean, ctx) };
    const event = {
      version: head + 1, key: fullKey ?? `${actor}:auto:${head + 1}:${Math.random().toString(36).slice(2, 10)}`,
      actor, player: def.subject(planned, ctx), type, v, week: ctx.week, payload: planned, at: ctx.at,
    };
    await db.appendEvent(event);
    await def.apply(db, event);
    await db.setHead(event.version);
    return { event, version: event.version, subject: event.player };
  });
}

// Rebuild the derived state from events alone, into an empty db (a memory store, say). Used by the tests to prove the
// tables never hold anything the log does not explain, and available to rebuild after a bug.
export async function replay(events, db, registry = ACTIONS) {
  for (const event of [...events].sort((a, b) => a.version - b.version)) {
    const def = registry.get(event.type);
    if (!def) throw new Error(`No action type "${event.type}" to replay event ${event.version}`);
    await db.appendEvent(event);
    await def.apply(db, event);
    await db.setHead(event.version);
  }
  return db;
}
