// A player's home, from the game's side: the document, its version, the guestbook, and the ways to change them.
// Tries the backend first (GET api/home/<owner>) and falls back to the same behaviour on this device (localStorage), for
// demo and offline runs. Read docs/ranked-game-home.md (contract) and docs/ranked-game-backend.md (server).
//
//   loadHome({ owner, me, preview, fetch, storage, game, earned, timeoutMs, watch, pollMs, strict }) -> Promise<Home>
//     owner: the player whose home it is; me: the player looking (null for a visitor who is not a player)
//     game: the loaded game (inventory.js), optional: gives the offline fallback the owner's items and trophies
//     earned: the owner's earned trophy ids, optional (default: trophiesOf(game.inventory[owner]))
//     strict: require a server home on entry, not a local substitute (shared play)
//     watch: refresh on focus and every pollMs while visible (default off: call refresh() yourself)
//   Home = {
//     source: 'server' | 'local', owner, me,
//     canEdit,                                // me === owner
//     home, version, guestbook, earned,       // getters, always the latest copy
//         // home: the document (home.js); version: the home's version, 0 until first saved (the baseVersion of a save);
//         // guestbook: [{ id, by, text, at }] newest first (id: pass an entry to removeEntry); earned: trophy ids the owner
//         // has earned (the edit catalog's trophies: placeable again after being put away)
//     save(home, { baseVersion }?) -> Promise<{ home, version }>  // the stored copy (including new trophies).
//       Pass the revision the document was edited against. Defaults to the client's current version.
//     sign(text) -> Promise<entry>                    // a visitor signs: trimmed, 1..280 characters, 3 a day per host
//     removeEntry(entryOrId) -> Promise<void>         // the owner deletes an entry from their guestbook
//     refresh({strict, minVersion}?) -> Promise<boolean> // conditional read; strict rejects failures or a missed game version
//     on('change', fn) -> off()                       // fn({ kind: 'home' | 'guestbook', home, version, guestbook })
//     stop()                                          // stop watching
//   }
// Errors (every rejection is an Error with a readable .message and a .code):
//   'conflict'  save: the home changed since you loaded it (another tab, a trophy placed meanwhile). The copy has been
//               replaced by the latest (a 'change' event) and the edit was NOT saved: apply it to the new home and save again.
//   'invalid'   save: the document is not valid. .errors = [{ path, message }] as validateHome gives them.
//   'not_yours' only the owner edits a home / deletes entries.   'own_home' you cannot sign your own guestbook.
//   'limit'     too many signatures today.   'bad_text' the text is empty or too long.   'not_a_player' visitors who are
//   not players cannot change anything.   'offline' the server cannot be reached; nothing was saved.   'failed' anything else.
//
// Local mode keeps these localStorage keys (prefix "ranked-game:v1:", scope "live", or "demo" for preview):
//   <scope>:home:<owner>        { home, version, placed }   the same bookkeeping as the server's game_homes row
//   <scope>:guestbook:<owner>   { next, entries, signs }    entries as served; signs: when each visitor signed (the limit
//                               counts signatures, so deleting an entry does not give them back)
// It runs the same shared code as the server: checkHomeSet (sanitize, validate, settle trophies) and the same limits.
import { defaultHome, sanitizeHome, settleHome, checkHomeSet, describeHomeErrors, normalizeGuestbookText, GUESTBOOK } from './home.js';
import { estateStage } from './estate.js';
import { isPlayer } from './world.js';
import { trophiesOf } from './trophies.js';
import { STORAGE_PREFIX, browserStorage, readJson, writeJson, newKey, withTimeout, headerOf } from './inventory.js';

// Homes exist for every player on the board (src/game/world.js keeps the list).
const DAY_MS = 24 * 60 * 60 * 1000;
const homeError = (message, code, extra = {}) => Object.assign(new Error(message), { code }, extra);
// Server refusal codes -> client codes.
const CODES = { stale: 'conflict', bad_home: 'invalid', not_yours: 'not_yours', own_home: 'own_home', limit: 'limit', bad_text: 'bad_text', not_a_player: 'not_a_player' };

const validHomeData = (d) => d && typeof d === 'object' && d.home && typeof d.home === 'object' && Number.isInteger(d.version) && Array.isArray(d.guestbook);
const sameBook = (a, b) => a.length === b.length && a.every((e, i) => e.id === b[i].id);

// Project published geometry for the offline street without opening every
// guestbook, settling new trophies or inspecting private editor drafts.
const storageKey = (owner, preview, name) => STORAGE_PREFIX + (preview ? 'demo' : 'live') + ':' + name + ':' + owner;
export function savedHomeStage(owner, { preview, storage = browserStorage() }) {
  return estateStage(readJson(storage, storageKey(owner, preview, 'home'))?.home);
}

export async function loadHome({
  owner, me = null, preview = false, fetch = globalThis.fetch, storage = browserStorage(), game = null, earned = null,
  timeoutMs = 4000, watch = false, pollMs = 30_000, strict = false,
} = {}) {
  if (!isPlayer(owner)) throw homeError('There is no home for "' + owner + '"', 'failed');
  const key = (name) => storageKey(owner, preview, name);
  const query = preview ? '?demo=1' : '';
  const listeners = new Set();
  const emit = (kind) => { for (const fn of listeners) { try { fn({ kind, home: state.home, version: state.version, guestbook: state.guestbook }); } catch (e) { console.error(e); } } };
  const state = { home: defaultHome(), version: 0, guestbook: [], earned: [], me, gameVersion: -1, etag: null };

  // ---- server ----
  async function fetchHome(etag = null) {
    if (typeof fetch !== 'function') return { data: null, why: 'no fetch' };
    try {
      const headers = { accept: 'application/json', ...(etag ? { 'if-none-match': etag } : {}) };
      const res = await withTimeout(fetch('api/home/' + owner + query, { headers }), timeoutMs);
      if (res.status === 304) return { data: null, notModified: true };
      if (!res.ok) return { data: null, why: 'HTTP ' + res.status };
      const data = await withTimeout(res.json(), timeoutMs);
      return validHomeData(data) ? { data, etag: headerOf(res, 'etag') } : { data: null, why: 'unexpected payload' };
    } catch (e) { return { data: null, why: String(e?.message ?? e) }; }
  }
  // Take the server's copy. Returns which parts changed. An answer older than what we have is ignored.
  function adopt(data, etag = null) {
    if (data.version < state.version || (Number.isFinite(data.gameVersion) && data.gameVersion < state.gameVersion)) return null;
    const homeChanged = data.version !== state.version || state.gameVersion < 0;
    const bookChanged = !sameBook(state.guestbook, data.guestbook);
    state.home = data.home; state.version = data.version;
    state.guestbook = data.guestbook.map((e) => ({ id: e.id, by: e.by, text: e.text, at: e.at }));
    state.earned = Array.isArray(data.earned) ? data.earned : state.earned;
    if (Number.isFinite(data.gameVersion)) state.gameVersion = data.gameVersion;
    state.me ??= data.me ?? null;
    if (etag) state.etag = etag;
    return { home: homeChanged, guestbook: bookChanged };
  }
  const announce = (changed) => { if (changed?.home) emit('home'); if (changed?.guestbook) emit('guestbook'); };

  // One typed action. A network failure is retried once with the same key (the server applies a key once).
  async function act(type, payload, baseVersion = null) {
    const body = JSON.stringify({ type, v: 1, key: newKey(), ...(baseVersion === null ? {} : { baseVersion }), payload });
    const send = () => fetch('api/game/actions' + query, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body });
    let res;
    try { res = await send(); } catch {
      try { res = await send(); } catch { throw homeError('The Ranked server is not reachable. Nothing was saved.', 'offline'); }
    }
    const answer = await res.json().catch(() => null);
    return { res, answer };
  }
  // The server's reply to an action: adopt the home it carries (refusals too), then throw the refusal as a readable error.
  function settleAnswer({ res, answer }) {
    const changed = validHomeData(answer?.home) ? adopt(answer.home) : { home: false, guestbook: false };
    announce(changed);
    if (res.ok) return answer;
    const code = CODES[answer?.code] ?? (res.status === 403 && !state.me ? 'not_a_player' : 'failed');
    throw homeError(answer?.error ?? 'The server refused that (HTTP ' + res.status + ')', code, answer?.errors ? { errors: answer.errors } : {});
  }

  // ---- local ----
  const ownedHere = () => (game ? new Set((game.inventory?.[owner] ?? []).map((g) => g.item)) : undefined);
  const earnedHere = () => earned ?? (game ? trophiesOf(game.inventory?.[owner] ?? []) : []);
  const readHome = () => {
    const stored = readJson(storage, key('home'));
    if (!stored || typeof stored.home !== 'object') return { home: defaultHome(), version: 0, placed: [] };
    return { home: sanitizeHome(stored.home), version: Number.isInteger(stored.version) ? stored.version : 0, placed: Array.isArray(stored.placed) ? stored.placed : [] };
  };
  const readBook = () => {
    const stored = readJson(storage, key('guestbook'));
    return { next: Number.isInteger(stored?.next) ? stored.next : 1, entries: Array.isArray(stored?.entries) ? stored.entries : [], signs: Array.isArray(stored?.signs) ? stored.signs : [] };
  };
  // Local equivalent of the server's trophy pass (settleHome, the same code): earned trophies never placed get a spot.
  function settleLocal() {
    const stored = readHome();
    const settled = settleHome({ home: stored.home, placed: stored.placed }, earnedHere());
    if (settled.added.length) writeJson(storage, key('home'), { home: settled.home, version: stored.version + 1, placed: settled.placed });
  }
  function adoptLocal() {
    const stored = readHome(), book = readBook();
    const changed = { home: stored.version !== state.version || state.gameVersion < 0, guestbook: !sameBook(state.guestbook, book.entries) };
    state.home = stored.home; state.version = stored.version; state.guestbook = book.entries; state.earned = earnedHere(); state.gameVersion = 0;
    return changed;
  }

  // ---- load ----
  const remote = await fetchHome();
  if (strict && !remote.data) throw homeError('Could not load the shared home.', 'offline');
  const source = remote.data ? 'server' : 'local';
  if (remote.data) adopt(remote.data, remote.etag);
  else { settleLocal(); adoptLocal(); }
  state.me ??= me;
  const canEdit = state.me !== null && state.me === owner;
  const asPlayer = () => { if (!state.me || !isPlayer(state.me)) throw homeError('Only players can change homes and guestbooks', 'not_a_player'); return state.me; };

  async function save(input, { baseVersion = state.version } = {}) {
    if (!canEdit) throw homeError('Only ' + owner + ' can change this home', 'not_yours');
    // Server mode checks the shape here and leaves the owner's items and trophies to the server (our copy may be older).
    const stored = source === 'local' ? readHome() : null;
    if (stored && stored.version !== baseVersion) {
      announce(adoptLocal());
      throw homeError('Your home changed somewhere else (another tab, or a new trophy). Here is the latest; apply your edit again.', 'conflict');
    }
    const checked = checkHomeSet(input, stored ? {
      previous: stored.home, owned: ownedHere(), earned: earnedHere(), placed: stored.placed,
    } : {});
    if (!checked.ok) throw homeError(describeHomeErrors(checked.errors), 'invalid', { errors: checked.errors });
    if (source === 'server') {
      const answer = settleAnswer(await act('home.set', { home: sanitizeHome(input) }, baseVersion));
      // A refresh may already have advanced the client beyond this particular acknowledgement.
      const stored = validHomeData(answer?.home) ? answer.home : state;
      return { home: stored.home, version: stored.version };
    }
    const same = JSON.stringify(sanitizeHome(stored.home)) === JSON.stringify(checked.home) && checked.placed.length === stored.placed.length && checked.placed.every((id) => stored.placed.includes(id));
    if (!same) writeJson(storage, key('home'), { home: checked.home, version: stored.version + 1, placed: checked.placed });
    announce(adoptLocal());
    return { home: state.home, version: state.version };
  }

  async function sign(text) {
    const by = asPlayer();
    if (by === owner) throw homeError('You cannot sign your own guestbook', 'own_home');
    let clean;
    try { clean = normalizeGuestbookText(text); } catch (error) { throw homeError(error.message, 'bad_text'); }
    if (source === 'server') {
      settleAnswer(await act('guestbook.sign', { host: owner, text: clean }));
      return state.guestbook.find((e) => e.by === by && e.text === clean) ?? null;
    }
    const book = readBook(), since = Date.now() - DAY_MS;
    const signs = book.signs.filter((s) => Date.parse(s.at) > since);
    if (signs.filter((s) => s.by === by).length >= GUESTBOOK.perDay) throw homeError('You can sign the same guestbook ' + GUESTBOOK.perDay + ' times a day', 'limit');
    const at = new Date().toISOString(), entry = { id: book.next, by, text: clean, at };
    writeJson(storage, key('guestbook'), { next: book.next + 1, entries: [entry, ...book.entries].slice(0, GUESTBOOK.shown), signs: [...signs, { by, at }] });
    announce(adoptLocal());
    return entry;
  }

  async function removeEntry(entry) {
    if (!canEdit) throw homeError('Only ' + owner + ' can delete entries from this guestbook', 'not_yours');
    const id = entry && typeof entry === 'object'
      ? entry.id ?? state.guestbook.find((e) => e.by === entry.by && e.text === entry.text && e.at === entry.at)?.id
      : entry;
    if (!Number.isInteger(id)) throw homeError('That guestbook entry is not in the book (refresh and try again)', 'failed');
    if (source === 'server') { settleAnswer(await act('guestbook.delete', { entry: id })); return; }
    const book = readBook();
    writeJson(storage, key('guestbook'), { ...book, entries: book.entries.filter((e) => e.id !== id) });
    announce(adoptLocal());
  }

  // Share the read, not its failure policy. A foreground refresh can join a
  // best-effort editor read, but must not acknowledge a newer invalidation.
  let refreshing = null;
  async function readLatest() {
    if (source === 'local') {
      settleLocal();
      const changed = adoptLocal();
      announce(changed);
      return changed.home || changed.guestbook;
    }
    const next = await fetchHome(state.etag);
    if (next.notModified) return false;
    if (!next.data) return null;
    const changed = adopt(next.data, next.etag);
    if (!changed) return null;
    announce(changed);
    return changed.home || changed.guestbook;
  }
  async function refresh({ strict = false, minVersion = 0 } = {}) {
    refreshing ??= readLatest().finally(() => { refreshing = null; });
    const changed = await refreshing;
    if (strict && (changed === null || state.gameVersion < Number(minVersion))) {
      throw homeError('Could not refresh the shared home.', 'offline');
    }
    return changed ?? false;
  }


  const stops = [];
  if (watch && typeof document !== 'undefined' && typeof globalThis.addEventListener === 'function') {
    const visible = () => document.visibilityState !== 'hidden';
    const onFocus = () => { void refresh(); };
    const onVisible = () => { if (visible()) void refresh(); };
    globalThis.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    const timer = pollMs > 0 ? setInterval(() => { if (visible()) void refresh(); }, pollMs) : null;
    stops.push(() => {
      globalThis.removeEventListener?.('focus', onFocus);
      document.removeEventListener?.('visibilitychange', onVisible);
      if (timer) clearInterval(timer);
    });
  }

  return {
    source, owner, canEdit, save, sign, removeEntry, refresh,
    get me() { return state.me; },
    get home() { return state.home; },
    get version() { return state.version; },
    get guestbook() { return state.guestbook; },
    get earned() { return state.earned; },
    on(event, fn) { if (event === 'change') listeners.add(fn); return () => listeners.delete(fn); },
    stop() { while (stops.length) stops.pop()(); },
  };
}
