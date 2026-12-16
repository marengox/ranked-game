// Inventory and loadouts for the game. Tries the backend first (GET api/game), and falls back to computing
// everything in the browser from the board (rewards.js) with loadouts kept in localStorage.
//
//   loadGame({ board, me, preview, fetch, storage, timeoutMs, watch, pollMs }) -> Promise<Game>
//   Game = {
//     source: 'server' | 'local',
//     launchWeek, me,                                  // me: player id or null
//     version,                                         // server mode: the game version this copy reflects (getter); local: null
//     inventory: { [playerId]: [{ item, week, reason }] },   // defaults first (week null), then by week
//     loadouts:  { [playerId]: { [slot]: itemId | null } },
//     canEdit(playerId) -> boolean,                    // only your own character
//     appearances: { [playerId]: appearance },          // every player's look (appearance.js); the defaults until changed
//     locations: { [playerId]: { lat, lon } | null },   // where each player is, rounded to one decimal (locations.js): it places the heroes on the stage, never shown as text
//     setLocation({ lat, lon }, source) -> Promise<boolean> // my own place: source 'geo' | 'zone'; posts the 'location' action when it moved more than half a degree (never throws; false: nothing was sent)
//     setAppearance(appearance) -> Promise<appearance>, // my own look only; whole or partial (missing fields keep the current look)
//     owns(playerId, itemId) -> boolean,
//     equip(playerId, slot, itemId | null) -> Promise<loadout>, // throws on a bad slot/item/owner/ownership, or what the server refused
//     unseen -> [{ item, week, reason }]               // my non-default items I have not looked at yet (getter)
//     markSeen(itemIds?) -> void                       // all of my items, or just these; empties `unseen`
//     portraitLook(playerId?) -> string                // the key of the portrait my current gear and look would render (see "Portraits")
//     refresh({ strict = false } = {}) -> Promise<boolean> // fetch again (If-None-Match); true if changed; strict throws on failure and can recover local fallback
//     stop() -> void                                   // stop watching the server (focus, visibility and polling)
//     on('change' | 'seen' | 'refresh' | 'locations', fn) -> off()  // locations: { locations } after any change of anybody's place; change: { player, slot, item, loadout } (slot null after a refresh;
//                                                      // setAppearance adds `appearance` to its event; read game.appearances[player]);
//   }                                                  // seen: { items }; refresh: { version }
// The inventory, loadouts and appearances objects keep their identity: a refresh updates them in place.
//
// Portraits (server mode, not demo data, players only): a dashboard can show each player's head as a plain image the server
// keeps (GET api/portraits/<player>.png). Only my own game can draw mine, so after load, and a moment after my gear or look
// changes (here, another tab or a refresh), it renders my portrait (src/scene/portrait.js, the picture the HUD shows) and posts
// it as a 'portrait' action, unless the server already holds one for the same look (state.portraits[me].look). Never blocks
// or fails the game: no WebGL, a refusal or no network just leaves the stored picture as it was, and it is tried again
// on the next change or load. A look key names gear and appearance plus PORTRAIT_REV: bump it when the drawing itself changes.
//
// Server mode (docs/ranked-game-backend.md): the server owns grants, loadouts and seen markers. Writes go through
// POST api/game/actions as typed actions ({ type, v, key, baseVersion, payload }); every answer carries the whole
// game state, which replaces this copy. A write based on an old version is refused (409, code "stale") and the
// copy is replaced by the server's, so two tabs cannot clobber each other. In a browser the game refreshes when the
// tab gets focus or becomes visible, and every pollMs while visible; an unchanged state costs a 304.
//
// Local mode keeps these localStorage keys (prefix "ranked-game:v1:", scope "live", or "demo" for preview/demo boards):
//   <scope>:loadout:<me>   my loadout, { slot: itemId | null }
//   <scope>:appearance:<me> my appearance (local mode; other players show their defaults)
//   <scope>:seen:<me>      item ids I have looked at (server mode keeps writing it too, as a backup of the server's)
//   live:grants            { launchWeek, inventory }: every grant ever computed on this device, so rewards of a
//                          finished season survive a board that forgets it
// Other players' loadouts (local mode): their best owned item per slot, by rarity and then most recent grant.
// My own loadout: the slots I chose (only explicit choices are stored); every other slot, or a choice I no longer
// own, shows my best owned item, so a new reward appears on me at once.
import { ITEMS, SLOT_IDS, itemById } from './catalog.js';
import { computeInventory, launchWeekOf } from './rewards.js';
import { sanitizeLoadout, bestLoadout, resolveLoadout } from './loadout.js';
import { validateAppearance, defaultAppearance, appearanceKey } from './appearance.js';
import { cleanLocation, movedEnough, locationsOf, DEMO_LOCATIONS, LOCATION_SOURCES } from './locations.js';

export { sanitizeLoadout, bestLoadout, resolveLoadout };
export const STORAGE_PREFIX = 'ranked-game:v1:';
export const PORTRAIT_REV = 1;
// What a portrait shows: the worn items (the aura is not drawn on a portrait) and the look. The server only stores it.
export const portraitLookKey = (loadout, appearance) => `p${PORTRAIT_REV}|${SLOT_IDS.filter((s) => s !== 'aura').map((s) => `${s}=${loadout?.[s] ?? ''}`).join(',')}|${appearance ? appearanceKey(appearance) : ''}`;
const PNG_PREFIX = 'data:image/png;base64,';
// The browser's renderer (the HUD's own: one WebGL context, cached); loaded when needed so the node tests never pull in three.js.
const PORTRAIT_FIRST_MS = 1500, PORTRAIT_DELAY_MS = 800;
const catalogIndex = new Map(ITEMS.map((item, i) => [item.id, i]));

// ---- storage ----
export function memoryStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => void map.set(k, String(v)), removeItem: (k) => void map.delete(k) };
}
export function browserStorage() {
  try {
    const s = globalThis.localStorage;
    if (!s) return memoryStorage();
    s.setItem(`${STORAGE_PREFIX}probe`, '1'); s.removeItem(`${STORAGE_PREFIX}probe`);
    return s;
  } catch { return memoryStorage(); } // private mode, blocked storage
}
export const readJson = (storage, key) => { try { const raw = storage.getItem(key); return raw == null ? null : JSON.parse(raw); } catch { return null; } };
export const writeJson = (storage, key, value) => { try { storage.setItem(key, JSON.stringify(value)); } catch { /* full or blocked: carry on in memory */ } };

// Two inventories merged, each item once (the earliest grant wins), in the order computeInventory produces.
export function mergeInventories(a, b) {
  const out = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const all = [...(a[id] ?? []), ...(b[id] ?? [])].filter((g) => itemById(g.item));
    all.sort((x, y) => (x.week === null ? 0 : 1) - (y.week === null ? 0 : 1) || (x.week ?? '').localeCompare(y.week ?? '') || catalogIndex.get(x.item) - catalogIndex.get(y.item));
    const seen = new Set();
    out[id] = all.filter((g) => !seen.has(g.item) && seen.add(g.item));
  }
  return out;
}

// ---- backend ----
export const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('timeout')), ms);
  promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
});
const validServerGame = (d) => d && typeof d === 'object' && typeof d.launchWeek === 'string'
  && d.inventory && typeof d.inventory === 'object' && d.loadouts && typeof d.loadouts === 'object'
  && Object.values(d.inventory).every(Array.isArray);
export const headerOf = (res, name) => { try { return res.headers?.get?.(name) ?? null; } catch { return null; } };

// -> { game, etag, why } ; { notModified: true } when the server answers 304 to If-None-Match.
async function fetchServerGame(fetchFn, query, timeoutMs, etag = null) {
  if (typeof fetchFn !== 'function') return { game: null, why: 'no fetch' };
  try {
    const headers = { accept: 'application/json', ...(etag ? { 'if-none-match': etag } : {}) };
    const res = await withTimeout(fetchFn(`api/game${query}`, { headers }), timeoutMs);
    if (res.status === 304) return { game: null, notModified: true, why: null };
    if (!res.ok) return { game: null, why: `HTTP ${res.status}` };
    const data = await withTimeout(res.json(), timeoutMs);
    return validServerGame(data) ? { game: data, etag: headerOf(res, 'etag'), why: null } : { game: null, why: 'unexpected payload' };
  } catch (e) { return { game: null, why: String(e?.message ?? e) }; }
}
export function newKey() {
  // Unlike randomUUID, getRandomValues is also available over plain HTTP.
  const { crypto } = globalThis;
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}
const sameLoadout = (a, b) => SLOT_IDS.every((slot) => (a?.[slot] ?? null) === (b?.[slot] ?? null));
const sameEntries = (a, b) => (a ?? []).length === (b ?? []).length && (a ?? []).every((g, i) => g.item === b[i].item && g.week === b[i].week);

// A player's appearance from the server's copy (default when missing or no longer valid; the old one when the server
// predates appearances and we already have one).
function lookOf(id, fromServer, current) {
  if (!fromServer) return current ?? defaultAppearance(id);
  try { return validateAppearance(fromServer, defaultAppearance(id)); } catch { return current ?? defaultAppearance(id); }
}

// ---- the game ----
export async function loadGame({
  board, me = null, preview = false, fetch = globalThis.fetch, storage = browserStorage(), timeoutMs = 4000,
  watch = typeof document !== 'undefined' && typeof globalThis.addEventListener === 'function', pollMs = 60_000,
  portrait = null, // (player, loadout, appearance) -> PNG data URL | null (main.js passes src/scene/portrait.js's portraitUrl); null/false: never post one
} = {}) {
  const demo = Boolean(preview || board?.demo);
  const scope = demo ? 'demo' : 'live';
  const key = (name) => `${STORAGE_PREFIX}${scope}:${name}`;
  const listeners = { change: new Set(), seen: new Set(), refresh: new Set(), locations: new Set() };
  const emit = (event, detail) => {
    for (const fn of listeners[event] ?? []) { try { fn(detail); } catch (e) { console.error(e); } }
    if (event === 'change' && detail?.player === me) syncPortrait(PORTRAIT_DELAY_MS);
  };
  const query = demo ? '?demo=1' : '';

  const remote = await fetchServerGame(fetch, query, timeoutMs);
  let source = remote.game ? 'server' : 'local';
  const players = board?.players?.map((p) => p.id) ?? Object.keys(remote.game?.inventory ?? {});

  let launchWeek;
  const inventory = {};
  const loadouts = {};
  const appearances = {};
  const locations = {}; // { [player]: { lat, lon } | null }, updated in place
  let version = null, etag = null;
  let serverSeen = new Set();
  let serverPortraits = {}, portraitTimer = null, portraitTried = null, stopped = false;
  const owned = (id) => new Set((inventory[id] ?? []).map((g) => g.item));
  const best = (id) => sanitizeLoadout(bestLoadout(inventory[id] ?? []), owned(id));

  // Replace everybody's place (in place); tells the listeners when any of them changed.
  function setLocations(next) {
    let changed = false;
    for (const id of players) {
      const was = locations[id] ?? null, now = next[id] ?? null;
      if ((was?.lat ?? null) !== (now?.lat ?? null) || (was?.lon ?? null) !== (now?.lon ?? null)) changed = true;
      locations[id] = now;
    }
    if (changed) emit('locations', { locations });
  }

  // Server mode: take the server's state. Returns the players whose inventory or loadout changed.
  function adopt(data, tag = null) {
    if (version !== null && Number.isFinite(data.version) && data.version < version) return []; // an older answer that arrived late
    const changed = [];
    launchWeek = data.launchWeek;
    for (const id of players) {
      const list = (data.inventory[id] ?? []).filter((g) => itemById(g.item));
      const ownedNow = new Set(list.map((g) => g.item));
      const loadout = sanitizeLoadout(data.loadouts[id], ownedNow);
      const look = lookOf(id, data.appearances?.[id], appearances[id]);
      if (!sameEntries(inventory[id], list) || !sameLoadout(loadouts[id], loadout) || !appearances[id] || appearanceKey(appearances[id]) !== appearanceKey(look)) changed.push(id);
      inventory[id] = list;
      loadouts[id] = loadout;
      appearances[id] = look;
    }
    if (Array.isArray(data.seen)) serverSeen = new Set(data.seen);
    serverPortraits = data.portraits && typeof data.portraits === 'object' ? data.portraits : {};
    setLocations(locationsOf(players, data.locations));
    version = Number.isFinite(data.version) ? data.version : version;
    if (tag) etag = tag;
    return changed;
  }

  if (remote.game) {
    adopt(remote.game, remote.etag);
  } else {
    launchWeek = launchWeekOf(board, { preview });
    let computed = computeInventory(board, { launchWeek });
    if (!demo) {
      const stored = readJson(storage, key('grants'));
      if (stored?.launchWeek === launchWeek && stored.inventory) computed = mergeInventories(computed, Object.fromEntries(Object.entries(stored.inventory).filter(([id]) => players.includes(id))));
      writeJson(storage, key('grants'), { launchWeek, inventory: computed });
    }
    Object.assign(inventory, computed);
    for (const id of players) {
      // Mine: the slots I chose myself (stored), and my best owned item in every slot I never chose, so a new
      // reward shows up on me at once. Others: their best owned item per slot.
      if (id === me) loadouts[id] = sanitizeLoadout(readJson(storage, key(`loadout:${id}`)), owned(id), best(id));
      else loadouts[id] = best(id);
      appearances[id] = defaultAppearance(id);
      locations[id] = demo ? cleanLocation(DEMO_LOCATIONS[id]) : null; // no server: the demo's places; otherwise only mine, once the sky has found it (setLocation)
      if (id === me) { try { appearances[id] = validateAppearance(readJson(storage, key(`appearance:${id}`)) ?? appearances[id], appearances[id]); } catch { /* a bad stored copy: the default look */ } }
    }
  }

  // My own place: from the sky's location (browser position or a time-zone city). Server mode posts it once and again only when it moved by
  // more than half a degree; the answer carries everybody's places. Local mode keeps it in memory. Demo data never posts. Never throws.
  async function setLocation(place, from) {
    const next = cleanLocation(place);
    if (!next || !me || !players.includes(me) || stopped || !LOCATION_SOURCES.includes(from)) return false;
    if (source !== 'server') { if (!demo) setLocations({ ...locations, [me]: next }); return false; }
    if (demo || !movedEnough(locations[me], next)) return false;
    try {
      const { res, answer } = await act('location', { ...next, source: from });
      if (validServerGame(answer?.game)) adopt(answer.game);
      return res.ok;
    } catch { return false; } // not reachable or refused (the weekly limit): the stage keeps what the server has
  }

  const seen = new Set(me ? readJson(storage, key(`seen:${me}`)) ?? [] : []);
  const canEdit = (id) => me !== null && id === me && players.includes(id);
  const announce = (ids) => { for (const id of ids) emit('change', { player: id, slot: null, item: null, loadout: { ...loadouts[id] } }); };

  // One typed action to the server. A network failure is retried once with the same key (the server applies a key once).
  async function act(type, payload) {
    const body = JSON.stringify({ type, v: 1, key: newKey(), baseVersion: version, payload });
    const send = () => fetch(`api/game/actions${query}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body });
    let res;
    try { res = await send(); } catch {
      try { res = await send(); } catch { throw new Error('The Ranked server is not reachable. Nothing was saved.'); }
    }
    const answer = await res.json().catch(() => null);
    return { res, answer };
  }

  async function equip(id, slot, itemId) {
    if (!SLOT_IDS.includes(slot)) throw new Error(`Unknown slot "${slot}"`);
    if (!players.includes(id)) throw new Error(`Unknown player "${id}"`);
    if (!canEdit(id)) throw new Error('You can only dress your own character');
    if (itemId !== null) {
      const item = typeof itemId === 'string' ? itemById(itemId) : null;
      if (!item) throw new Error(`Unknown item "${itemId}"`);
      if (item.slot !== slot) throw new Error(`${item.name} does not go in the ${slot} slot`);
      if (!owned(id).has(itemId)) throw new Error(`You do not own ${item.name}`);
    }
    if (source === 'server') {
      const { res, answer } = await act('equip', { slot, item: itemId });
      // The server sends its state with a refusal too (a stale version, an item no longer owned): take it either way.
      const changed = validServerGame(answer?.game) ? adopt(answer.game) : [];
      announce(changed.filter((p) => p !== id));
      if (!res.ok) {
        if (changed.includes(id)) announce([id]);
        throw new Error(answer?.error ?? `Could not save the loadout (HTTP ${res.status})`);
      }
      if (!validServerGame(answer?.game) && answer?.loadout) loadouts[id] = sanitizeLoadout(answer.loadout, owned(id));
    } else {
      // Store only explicit choices, so slots I never touched keep following my best item.
      const choices = { ...(readJson(storage, key(`loadout:${id}`)) ?? {}), [slot]: itemId };
      writeJson(storage, key(`loadout:${id}`), choices);
      loadouts[id] = sanitizeLoadout(choices, owned(id), best(id));
    }
    emit('change', { player: id, slot, item: loadouts[id][slot], loadout: { ...loadouts[id] } });
    return { ...loadouts[id] };
  }

  // My own look: validated here (missing fields keep my current look) and by the server, which stores it and tells
  // everyone. Like equip, a refusal brings the server's state with it; a stale one says so.
  async function setAppearance(input) {
    if (!me || !players.includes(me)) throw new Error('Only players can change their appearance');
    let look;
    try { look = validateAppearance(input, appearances[me]); } catch (error) { throw Object.assign(new Error(error.message), { field: error.field ?? null }); }
    if (source === 'server') {
      const { res, answer } = await act('appearance', { appearance: look });
      const changed = validServerGame(answer?.game) ? adopt(answer.game) : [];
      announce(changed.filter((p) => p !== me));
      if (!res.ok) {
        if (changed.includes(me)) announce([me]);
        throw Object.assign(new Error(answer?.error ?? `Could not save the appearance (HTTP ${res.status})`), { code: answer?.code ?? null });
      }
      if (!validServerGame(answer?.game)) appearances[me] = look;
    } else {
      writeJson(storage, key(`appearance:${me}`), look);
      appearances[me] = look;
    }
    emit('change', { player: me, slot: null, item: null, loadout: { ...loadouts[me] }, appearance: appearances[me] });
    return appearances[me];
  }

  function markSeen(ids) {
    if (!me) return;
    const mine = (inventory[me] ?? []).map((g) => g.item);
    const marked = (ids ?? mine).filter((i) => mine.includes(i));
    const earned = new Set((inventory[me] ?? []).filter((g) => g.week !== null).map((g) => g.item));
    const fresh = marked.filter((i) => earned.has(i) && !seen.has(i) && !serverSeen.has(i));
    for (const i of marked) seen.add(i);
    writeJson(storage, key(`seen:${me}`), [...seen]);
    emit('seen', { items: marked });
    if (source === 'server' && fresh.length) {
      act('seen', { items: fresh })
        .then(({ answer }) => { if (validServerGame(answer?.game)) announce(adopt(answer.game)); })
        .catch(() => { /* kept on this device; the server learns it next time */ });
    }
  }

  // Post my portrait when the server's is not of my current look. One attempt per look and session; a change in between wins.
  const myLook = () => portraitLookKey(loadouts[me], appearances[me]);
  function syncPortrait(delay) {
    if (!portrait || source !== 'server' || demo || !me || stopped || !players.includes(me)) return;
    clearTimeout(portraitTimer);
    portraitTimer = setTimeout(() => { postPortrait().catch(() => { /* kept as it was: tried again on the next change or load */ }); }, delay);
    portraitTimer.unref?.();
  }
  async function postPortrait() {
    const look = myLook();
    if (look === portraitTried || serverPortraits[me]?.look === look) return;
    portraitTried = look;
    const url = await portrait(me, { ...loadouts[me] }, appearances[me]);
    if (stopped || typeof url !== 'string' || !url.startsWith(PNG_PREFIX) || myLook() !== look) return;
    const { answer } = await act('portrait', { look, png: url.slice(PNG_PREFIX.length) });
    if (validServerGame(answer?.game)) announce(adopt(answer.game).filter((p) => p !== me));
  }

  let refreshing = null;
  function refresh({ strict = false } = {}) {
    if (source !== 'server' && !strict) return Promise.resolve(false);
    refreshing ??= (async () => {
      try {
        const next = await fetchServerGame(fetch, query, timeoutMs, etag);
        if (!next.game) {
          if (next.notModified) return false;
          throw new Error(`The inventory could not refresh: ${next.why ?? 'unavailable'}`);
        }
        const before = version;
        const changed = adopt(next.game, next.etag);
        source = 'server'; // strict live refresh can recover an initial transient local fallback
        announce(changed);
        if (version !== before) emit('refresh', { version });
        return changed.length > 0 || version !== before;
      } finally { refreshing = null; }
    })();
    return strict ? refreshing : refreshing.catch(() => false);
  }

  // Notice changes made elsewhere (another tab, another device, the hourly grants): on focus, when the tab becomes
  // visible, and every pollMs while it is visible.
  const stops = [];
  if (source === 'server' && watch) {
    const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const onFocus = () => { void refresh(); };
    const onVisible = () => { if (visible()) void refresh(); };
    globalThis.addEventListener?.('focus', onFocus);
    globalThis.document?.addEventListener?.('visibilitychange', onVisible);
    const timer = pollMs > 0 ? setInterval(() => { if (visible()) void refresh(); }, pollMs) : null;
    stops.push(() => {
      globalThis.removeEventListener?.('focus', onFocus);
      globalThis.document?.removeEventListener?.('visibilitychange', onVisible);
      if (timer) clearInterval(timer);
    });
  }

  syncPortrait(PORTRAIT_FIRST_MS);

  return {
    get source() { return source; }, me, inventory, loadouts, appearances, locations, canEdit, equip, setAppearance, markSeen, refresh, setLocation,
    get launchWeek() { return launchWeek; },
    get version() { return version; },
    owns: (id, itemId) => owned(id).has(itemId),
    get unseen() { return me ? (inventory[me] ?? []).filter((g) => g.week !== null && !seen.has(g.item) && !serverSeen.has(g.item)) : []; },
    on(event, fn) { (listeners[event] ??= new Set()).add(fn); return () => listeners[event].delete(fn); },
    portraitLook: (id = me) => portraitLookKey(loadouts[id], appearances[id]),
    stop() { stopped = true; clearTimeout(portraitTimer); while (stops.length) stops.pop()(); },
  };
}
