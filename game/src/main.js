// The app shell: loads the board, derives everything, creates the 3D scene and the HUD, and wires them together.
//   data     src/data/        GET api/me + api/board (+ the offline fixture), derive()
//   game     src/game/inventory.js  loadGame(): inventory and loadouts
//   scene    src/scene/       three.js diorama (fed SceneState, emits 'select' / 'hover')
//   hud      src/hud/         panels, charts, selection panels
// Preview parameters: ?demo=1 (server demo data)  ?fixture=1 (offline fixture)  ?theme=haunted|glacier|meadow|volcano
// ?scheme=dark|light (= night / day)  ?sky=night|dawn|day|dusk  ?weather=clear|cloudy|rain|snow|fog|storm  ?intensity=0..1  ?lat=&lon= (the viewer's place)  ?select=<player id>|boss  ?boss=fight|fresh  ?raid=<boss id>  ?quiet=1 (no celebrations)
// ?locs=london,sf,tokyo (where Ben, Cleo and Ada are; pictures)  ?celebrate=1 (replay them)  ?cards=1 (replay the event cards)  ?rules=<chapter id> (open the rule book)  ?check=1 (layout report in the page title, see scripts/check.sh)
// Routes: #home/<player id> opens that player's home (src/home/); the stage is disposed while you are there and rebuilt on the way back.
// #work/<player id>[/weeks|work|inbox] opens the in-game tools (src/hud/tools/) over whatever is showing: the stage or a home.
import './fonts/fonts.css'; // self-hosted, before the HUD styles that use them
import { createScene } from './scene/index.js';
import { loadGame } from './game/inventory.js';
import { THEMES } from './game/world.js';
import { loadData, loadBoard, signInUrl } from './data/index.js';
import { loadBranding, applyBranding } from './data/branding.js';
import { setGameZone, zoneOfBoard } from './data/zone.js';
import { createLiveClient, singleFlight } from './data/live-client.js';
import { derive } from './data/derive.js';
import { sceneState, celebrations } from './data/scene-state.js';
import { eventCards } from './data/lp-events.js';
import { initScheme } from './hud/scheme.js';
import { createSkyClock } from './game/sky-client.js';
import { createHud } from './hud/hud.js';
import { createLabels } from './hud/labels.js';
import { setPortraitSource, refreshPortraits } from './hud/art.js';
import { portraitUrl } from './scene/portrait.js';
import { itemById } from './game/catalog.js';
import { PLAYERS, syncPlayers } from './game/world.js';
import { playerRoute } from './home/route.js';
import { parseLocs } from './game/locations.js';

const query = new URLSearchParams(location.search);
const root = document.documentElement;
let canvas = document.getElementById('scene');
const hudRoot = document.getElementById('hud');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SEEN_KEY = 'ranked-seen';
const EVENTS_KEY = 'ranked-events-seen'; // the scored events this device has shown a card for (so a refresh does not replay them)

const scheme = initScheme();

function fail(error) {
  // Signed out (a first visit, or an expired session): straight to the sign-in page, which brings the viewer back here.
  if (error?.status === 401) { location.replace(signInUrl(location)); return; }
  document.querySelector('.loading')?.remove();
  root.dataset.state = 'error';
  hudRoot.innerHTML = `<div class="h-state"><div class="box"><h1>RANKED</h1><p>${String(error.message ?? error).replace(/[<>&]/g, '')}</p><p><a href="">Try again</a> &middot; <a href="/">Back to the dashboard</a></p></div></div>`;
  document.title = JSON.stringify({ ok: false, error: String(error.message ?? error) });
}

function readSeen() { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]')); } catch { return new Set(); } }
function writeSeen(set) { try { localStorage.setItem(SEEN_KEY, JSON.stringify([...set].slice(-60))); } catch { /* storage may be disabled */ } }

// Event cards: every scored event of the open day this device has not shown yet flashes as "L PR +6.7 LP" (src/hud/event-cards.js).
// The ones already on the board when the device first opens the game only count as seen (eventCards shows today's, not the season).
let eventSeen = null;
async function flashEvents(board, me, { replay = false } = {}) {
  if (!eventSeen) {
    try { eventSeen = new Set(JSON.parse(localStorage.getItem(EVENTS_KEY) ?? '[]')); } catch { eventSeen = new Set(); }
  }
  const seen = eventSeen;
  const { cards, more, all } = eventCards(board, seen, { me, force: replay && query.get('cards') === '1' });
  for (const key of all) seen.add(key);
  try { localStorage.setItem(EVENTS_KEY, JSON.stringify([...new Set([...seen, ...all])].slice(-600))); } catch { /* storage may be disabled */ }
  if (!cards.length) return;
  let host = document.getElementById('event-cards');
  if (!host) { host = document.createElement('div'); host.id = 'event-cards'; document.body.append(host); }
  const { showEventCards } = await import('./hud/event-cards.js');
  await showEventCards(host, { cards, more }, { reduced: reducedMotion });
}

// The board's players join the game's list (src/game/world.js); the themes colour the demo players, anyone else gets their
// list colour as --p-<id> (one colour for both schemes).
function usePlayers(board) {
  setGameZone(zoneOfBoard(board));
  syncPlayers(board?.players ?? []);
  const styles = getComputedStyle(root);
  for (const p of PLAYERS) if (!styles.getPropertyValue('--p-' + p.id).trim()) root.style.setProperty('--p-' + p.id, p.color);
}

async function start() {
  const [data, branding] = await Promise.all([loadData(), loadBranding({ offline: query.get('fixture') === '1' })]);
  applyBranding(branding);
  usePlayers(data.board);
  const art = THEMES[query.get('theme')] ? query.get('theme') : null;
  const deriveOpts = { theme: art, raid: query.get('raid'), scenario: ['fight', 'fresh'].includes(query.get('boss')) ? query.get('boss') : 'as-is' };
  let s = derive(data.board, deriveOpts);
  root.dataset.art = s.theme;
  // The offline fixture has no server behind it: answer 404 so the game goes straight to local mode (no failing requests).
  const offline = data.source === 'fixture' ? { fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }) } : {};
  const game = await loadGame({ board: data.board, me: data.me, preview: data.demo, portrait: portraitUrl, watch: false, ...offline });
  setPortraitSource((id) => game.loadouts?.[id], (id) => game.appearances?.[id]); // HUD portraits are cropped from the composed characters in their current gear and look

  // The sky: the viewer's local time of day and the weather where they are (src/game/sky.js, sky-client.js). It drives the HUD scheme,
  // the scene and an open home; there is no dark/light toggle.
  const clock = createSkyClock({ demo: data.demo, offline: data.source === 'fixture' });
  scheme.follow(clock.get());

  let scene = null, labels = null, selected = null;
  const mountScene = () => {
    try { scene = createScene(canvas, { reducedMotion }); } catch (error) { console.warn('The 3D scene could not start:', error); scene = null; }
  };
  mountScene();

  // Where each player is places the heroes on the ring round the boss (src/env/combat.js). Mine is the sky's own place: posted once after load and
  // again when it moves by more than half a degree (game.setLocation; the browser's position when granted, else the time zone's city).
  // ?locs=london,sf,tokyo (dev) pins every player's place for pictures (src/game/locations.js parseLocs); nothing is posted then.
  const pinned = query.has('locs') ? parseLocs(query.get('locs'), PLAYERS.map((p) => p.id)) : null;
  const postPlace = (place = clock.location()) => {
    if (pinned || !place || !['browser', 'zone'].includes(place.source)) return; // previews (?lat=&lon=) post nothing
    game.setLocation({ lat: place.lat, lon: place.lon }, place.source === 'browser' ? 'geo' : 'zone').catch?.(() => {});
  };
  const push = () => scene?.setState(sceneState(s, game, { colorScheme: scheme.get(), sky: clock.get(), me: data.me, selected, ...(pinned ? { locations: pinned } : null) }));
  function select(target) {
    selected = target?.kind ? { kind: target.kind, id: target.id } : null;
    push();
    scene?.focus(selected);
    hud.select(selected);
    labels?.select(selected);
  }
  // The HUD measures its panels and tells the scene how much of the canvas it covers, so the stage is framed in the free area.
  const hud = createHud(hudRoot, { onSelect: select, onLayout: (insets) => scene?.setInsets(insets) });
  document.querySelector('.loading')?.remove();
  hud.render(s, { game, me: data.me, demo: data.demo, googleWarning: data.googleWarning, branding });
  push();
  const wireScene = () => {
    if (scene) labels = createLabels(document.getElementById('tags'), scene, s, { me: data.me });
    scene?.on('select', (t) => select(t?.kind ? t : null));
    scene?.on('hover', (t) => { hud.hover(t); labels?.hover(t); canvas.classList.toggle('pick', Boolean(t)); });
  };
  wireScene();
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && selected) select(null); });
  game.on('change', () => { push(); refreshPortraits(document); });
  game.on('locations', push);
  clock.onLocation((place) => postPlace(place));
  postPlace();
  scheme.onChange(() => { push(); requestAnimationFrame(hud.redraw); });
  // every minute and whenever the weather arrives: the HUD scheme first (a change redraws), then the scene and an open home
  clock.onChange((sky) => { scheme.follow(sky); scene?.setSky(sky); applyHomeSky(); });
  let timer = 0;
  addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(() => { hud.redraw(); scene?.resize(); }, 120); });
  document.fonts?.ready.then(() => hud.redraw());

  const pre = query.get('select');
  if (pre) select(pre === 'boss' ? (s.boss && { kind: 'boss', id: s.boss.boss.id }) : s.players.some((p) => p.id === pre) ? { kind: 'player', id: pre } : null);

  // After a write in the tools (a claim, a ship, an override, an excused week, a sync): fetch the board again, derive it
  // again and redraw the HUD, the stage's tags and the game's server state. Resolves to the fresh board.
  const refreshBoard = singleFlight(async () => {
    const board = data.source === 'fixture' ? data.board : await loadBoard({ demo: data.demo });
    const next = derive(board, deriveOpts); // derive before touching the last good board
    data.board = board;
    usePlayers(board);
    s = next;
    root.dataset.art = s.theme;
    hud.render(s, { game, me: data.me, demo: data.demo, googleWarning: data.googleWarning, branding });
    if (scene && labels) { labels.destroy(); labels = createLabels(document.getElementById('tags'), scene, s, { me: data.me }); labels.select(selected); }
    push();
    window.__ranked.s = s;
    if (!query.has('quiet') || query.get('cards') === '1') void flashEvents(board, data.me).catch((e) => console.warn('event cards', e));
    await tools?.update(board, { details: true });
    return board;
  });
  function reloadBoard({ inventory = true } = {}) {
    // The live tuple refreshes only changed parts; manual refresh catches up both in parallel.
    const board = refreshBoard();
    return inventory ? Promise.all([board, game.refresh?.()]).then(([fresh]) => fresh) : board;
  }

  // ---- routes: #home/<player> and #work/<player>[/tab] ----
  // The stage is disposed while a home is open (one WebGL context at a time) and rebuilt, with the same selection, on return.
  // The tools open over the stage or over a home and never touch either; closing them goes back where you came from.
  const homeEl = document.createElement('div');
  homeEl.id = 'home';
  document.body.append(homeEl);
  let home = null, cameFromStage = false, tools = null, toolsFromApp = false, closingTools = false;
  // An open home follows the sky too: handle.setSky(sky) (or world.setSky once the world exists).
  function applyHomeSky() {
    const h = home?.handle, sky = clock.get();
    if (!h || !sky) return;
    try { (h.setSky ?? h.world?.setSky)?.call(h.setSky ? h : h.world, sky); } catch (e) { console.warn('home sky', e); }
  }
  const parseHash = () => playerRoute(location.hash, data.board.players);
  function leaveStage() {
    labels?.destroy(); labels = null;
    scene?.dispose(); scene = null;
    if (window.__ranked) window.__ranked.scene = null;
    canvas.style.display = 'none'; hudRoot.style.display = 'none'; document.getElementById('tags').style.display = 'none';
  }
  function returnToStage() {
    const fresh = canvas.cloneNode(false); // a new canvas: the old one's context belonged to the disposed renderer
    canvas.replaceWith(fresh); canvas = fresh;
    canvas.style.display = ''; hudRoot.style.display = ''; document.getElementById('tags').style.display = '';
    mountScene(); wireScene();
    push(); scene?.focus(selected); labels?.select(selected);
    requestAnimationFrame(hud.redraw);
    window.__ranked.scene = scene;
  }
  const leaveRoute = () => { if (history.length > 1 && toolsFromApp) history.back(); else if (location.hash) history.replaceState(null, '', location.pathname + location.search); };
  async function showTools(id, tab, initial) {
    if (tools) { tools.setPlayer(id); tools.setTab(tab ?? 'history'); return; }
    const { openTools } = await import('./hud/tools/index.js');
    const { createApi } = await import('./hud/tools/api.js');
    if (tools || parseHash()?.kind !== 'work') return;
    toolsFromApp = !initial;
    tools = openTools({
      board: data.board, me: data.me, demo: data.demo, player: id, tab: tab ?? 'history',
      api: createApi({ demo: data.demo, ...(offline.fetch ? { fetchFn: offline.fetch } : {}) }), reload: reloadBoard,
      onPlayer: (to) => history.replaceState(null, '', `#work/${to}`),
      onClose: () => { tools = null; window.__ranked.tools = null; if (!closingTools) leaveRoute(); },
    });
    window.__ranked.tools = tools;
  }
  function hideTools() { if (!tools) return; closingTools = true; tools.close(); closingTools = false; }
  async function route(initial = false) {
    const r = parseHash();
    if (r?.kind === 'work') { await showTools(r.id, r.tab, initial); return; } // the stage or the home underneath stays as it is
    hideTools();
    const owner = r?.kind === 'home' ? r.id : null;
    if (home && home.owner !== owner) { home.handle.dispose(); home = null; if (!owner) returnToStage(); }
    if (!owner || home) return;
    if (scene || labels) { cameFromStage = !initial; leaveStage(); }
    const { openHome } = await import('./home/index.js');
    if (parseHash()?.id !== owner || parseHash()?.kind !== 'home' || home) return;
    const handle = openHome({
      container: homeEl, owner, me: data.me, game, reducedMotion, homeOptions: { preview: data.demo, ...offline },
      onExit: () => { if (cameFromStage && history.length > 1) history.back(); else location.hash = ''; },
    });
    home = { owner, handle };
    window.__ranked.home = handle;
    applyHomeSky(); handle.ready?.then?.(applyHomeSky, () => {});
  }
  addEventListener('hashchange', () => route());

  root.dataset.ready = 'true';
  window.__ranked = { scene, hud, s, game, select, reloadBoard, clock, get labels() { return labels; } };
  if (query.get('layout') === '1') setTimeout(() => { document.title = 'LAYOUT ' + JSON.stringify(window.__ranked.scene?.layout?.() ?? null); }, 6000); // dev: the ring layout in the page title
  if (query.has('rules')) import('./hud/rules/index.js').then((m) => m.openRules({ chapter: query.get('rules') || undefined })); // dev: open the rule book (at a chapter id)
  if (parseHash()) await route(true);
  if (query.has('check')) { const { runCheck } = await import('./hud/check.js'); runCheck({ select }); return; }
  if (!query.has('quiet') || query.get('cards') === '1') flashEvents(data.board, data.me, { replay: true }).catch((e) => console.warn('event cards', e));
  // Live mode is deliberately absent in demos/offline previews. The inventory's legacy watcher
  // is disabled above: this client owns all visibility/focus/retry scheduling.
  const liveEnabled = !data.demo && data.source === 'api' && query.get('demo') !== '1';
  const live = createLiveClient({
    enabled: liveEnabled,
    onBoard: () => reloadBoard({ inventory: false }),
    onGame: () => game.refresh({ strict: true }),
    onActivity: () => tools?.update(data.board, { details: true }),
  });
  window.__ranked.live = live;
  if (!query.has('quiet')) await celebrate(s, scene, hud, game, data.me);
}

// Play what happened at the last close, once per player (remembered in localStorage); ?celebrate=1 replays it.
// Items I was newly granted (game.unseen) play an 'unlock'. They are remembered here (SEEN_KEY) so they don't replay, but
// they are NOT marked seen in the game: the dress-up screen does that when you open your wardrobe, so "new" badges survive
// until you have looked.
async function celebrate(s, scene, hud, game, me) {
  const seen = readSeen(), force = query.get('celebrate') === '1';
  const todo = celebrations(s).filter((c) => force || !seen.has(c.key));
  const found = game.unseen.filter((e) => itemById(e.item));
  for (const e of found) todo.push({ key: `item:${e.item}`, effect: { type: 'unlock', player: me, item: e.item }, text: `${itemById(e.item).name} is yours!`, item: e.item });
  if (!todo.length) return;
  await new Promise((r) => setTimeout(r, 1200));
  for (const c of todo) {
    seen.add(c.key); writeSeen(seen);
    await Promise.all([hud.message(c.text), c.effect ? scene?.play(c.effect).catch(() => {}) : null]);
  }
}

start().catch(fail);
