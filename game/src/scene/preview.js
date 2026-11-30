// Dev page: /pages/scene.html?theme=haunted&scheme=dark (or &sky=night|dawn|day|dusk&weather=clear|cloudy|rain|snow|fog|storm&intensity=0..1)&aura=glow|rising|orbit&beaten=1&hp=0.6&sel=cleo|boss&focus=cleo|boss
// &idle=1 is a month with no goals (no fight), &ambient=0 keeps the ambient fight off (the stance stays), &effect=swing|counter freezes an ambient beat (a hero's swing, the boss's strike at &player=).
// &locs=london,sf,tokyo puts ben, cleo and ada in those cities (default: the demo's, Ben and Cleo in London and Ada in San Francisco; none = no places yet; src/game/locations.js parseLocs).
// &equip=<player|all>:<item id>,... dresses players in catalog items.
// Headless screenshots: &az=<radians around the target, 0 = default front>&pol=<radians from straight up>&dist=<units>
// (ignores the stage's camera limits), and &effect=hit|beaten|promotion|unlock&t=<0..1> to freeze that effect t of the
// way through (&player=ben|cleo|ada and &item=<catalog id> pick who and what). rm=1 forces reduced motion. &hover=ben|cleo|ada|boss puts the pointer on that figure. &pick=1 checks picking (a ray below each head and the boss's head, and empty space) and prints it in #log.
// The bottom-left line prints the camera.
// The scene with demo state, buttons for every play() effect and focus. Not shipped.
import { createScene } from './index.js';
import { THEMES, bossById } from '../game/world.js';
import { defaultLoadout, itemById } from '../game/catalog.js';
import { previewSky, skyForScheme } from '../game/sky.js';
import { parseLocs } from '../game/locations.js';

const q = new URLSearchParams(location.search);
const theme = THEMES[q.get('theme')] ? q.get('theme') : 'haunted', schemeParam = q.get('scheme') === 'light' ? 'light' : 'dark';
const forced = previewSky(q); // ?sky= / ?weather= (docs/ranked-game.md "Sky"); ?scheme= alone means night / day
const sky = forced?.sky ?? skyForScheme(schemeParam, forced?.weather), colorScheme = sky.scheme;
const bossId = q.get('boss') ?? { haunted: 'echo', glacier: 'hydra', meadow: 'kraken', volcano: 'dragon' }[theme];
const aura = { glow: { kind: 'glow', particle: 'spark', colors: ['#ffd24a'], density: 0.6 }, rising: { kind: 'rising', particle: 'ember', colors: ['#ff9a3a', '#ffd24a'], density: 0.6 }, orbit: { kind: 'orbit', particle: 'star', colors: ['#b05cff', '#ffffff'], density: 0.6 } }[q.get('aura')];
// &particle=rock&colors=a1a1a1,ff0000&size=1.5&density=0.8 override the aura's own parameters
if (aura) { if (q.get('particle')) aura.particle = q.get('particle'); if (q.get('colors')) aura.colors = q.get('colors').split(',').map((c) => '#' + c); if (q.get('size')) aura.size = Number(q.get('size')); if (q.get('density')) aura.density = Number(q.get('density')); }
// &equip=ben:diamond-circlet,cleo:phoenix-plume,all:gilded-aegis puts catalog items on players (the slot comes from the catalog).
const equip = (id) => { const l = defaultLoadout(); for (const pair of (q.get('equip') ?? '').split(',').filter(Boolean)) { const [who, item] = pair.split(':'); const it = itemById(item); if (it && (who === id || who === 'all')) l[it.slot] = it.id; } return l; };
const mk = (id, name, place, rank, lp) => ({ id, name, place, rank, rankName: ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Challenger'][rank], rankLp: lp, loadout: equip(id), ...(aura && id === 'cleo' ? { aura } : {}) });
const state = {
  theme, colorScheme, sky, me: 'cleo',
  locations: parseLocs(q.get('locs') ?? 'demo', ['ben', 'cleo', 'ada']), // ?locs=london,sf,tokyo (ben,cleo,ada) | ben:london,ada:sf | none | demo (default): where each player is
  players: [mk('ben', 'Ben', 2, 3, 310), mk('cleo', 'Cleo', 1, 4, 420), mk('ada', 'Ada', 3, 2, 180)],
  boss: { ...bossById(bossId) ?? { id: bossId, name: bossId }, hp: q.get('idle') === '1' ? 1 : Number(q.get('hp') ?? 0.7), beaten: q.get('beaten') === '1', ...(q.get('idle') === '1' ? { idle: true, remaining: 3 } : null) },
  selected: q.get('sel') ? (q.get('sel') === 'boss' ? { kind: 'boss', id: bossId } : { kind: 'player', id: q.get('sel') }) : null,
};
const scene = createScene(document.getElementById('c'), { reducedMotion: q.get('rm') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches });
scene.setState(state);
const log = document.getElementById('log');
const say = (s) => { log.textContent = s; };
scene.on('select', (t) => { say('select ' + JSON.stringify(t)); state.selected = t.kind ? t : null; scene.setState({ selected: state.selected }); });
scene.on('hover', (t) => say('hover ' + JSON.stringify(t)));

const bar = document.getElementById('bar');
const btn = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; bar.append(b); };
for (const t of Object.keys(THEMES)) { const a = document.createElement('a'); a.textContent = t; a.href = '?theme=' + t + '&scheme=' + colorScheme + (q.has('sky') ? '&sky=' + q.get('sky') : '') + (q.has('weather') ? '&weather=' + q.get('weather') + '&intensity=' + (q.get('intensity') ?? 0.7) : ''); bar.append(a); }
const other = colorScheme === 'dark' ? 'light' : 'dark';
{ const a = document.createElement('a'); a.textContent = other; a.href = '?theme=' + theme + '&scheme=' + other; bar.append(a); }
btn('hit', () => scene.play({ type: 'hit', player: 'cleo' }).then(() => say('hit done')));
btn('beaten', () => { scene.setState({ boss: { ...state.boss, beaten: true, hp: 0 } }); scene.play({ type: 'beaten' }).then(() => say('beaten done')); });
btn('revive', () => scene.setState({ boss: { ...state.boss, beaten: false, hp: 0.7 } }));
btn('promotion', () => scene.play({ type: 'promotion', player: 'ada' }));
btn('unlock', () => scene.play({ type: 'unlock', player: 'ben', item: 'diamond-circlet' }));
btn('swap 1<->2', () => { const [a, b] = state.players; [a.place, b.place] = [b.place, a.place]; scene.setState({ players: [...state.players] }); });
for (const id of ['ben', 'cleo', 'ada', 'boss']) btn('focus ' + id, () => scene.focus({ kind: id === 'boss' ? 'boss' : 'player', id: id === 'boss' ? bossId : id }));
btn('focus none', () => scene.focus(null));
addEventListener('resize', () => scene.resize());
if (q.get('focus')) scene.focus(q.get('focus') === 'boss' ? { kind: 'boss', id: bossId } : { kind: 'player', id: q.get('focus') });
window.__scene = scene;
const num = (k) => (q.has(k) ? Number(q.get(k)) : undefined);
if (q.has('az') || q.has('pol') || q.has('dist')) scene.setView({ azimuth: num('az'), polar: num('pol'), distance: num('dist') });
const effect = q.get('effect');
if (effect) {
  const who = q.get('player') ?? { hit: 'ben', promotion: 'ada', unlock: 'cleo' }[effect];
  if (effect === 'beaten') scene.setState({ boss: { ...state.boss, beaten: true, hp: 0 } });
  scene.freeze({ type: effect, player: who, item: q.get('item') ?? 'diamond-circlet' }, num('t') ?? 0.5);
}
const dbg = document.createElement('div'); dbg.id = 'cam'; dbg.style.cssText = 'position:fixed;left:8px;bottom:8px;background:#000a;padding:4px'; document.body.append(dbg);
setInterval(() => { const s = scene.cameraState(); if (s) dbg.textContent = 'camera polar ' + s.polar.toFixed(3) + ' azimuth ' + s.azimuth.toFixed(3) + ' distance ' + s.distance.toFixed(2); }, 100);

if (q.get('pick') === '1') {
  setTimeout(() => {
    scene.settle();
    const r = document.getElementById('c').getBoundingClientRect(), out = {};
    const at = (kind, id, dy) => { const a = scene.anchor({ kind, id, part: 'feet' }), h = scene.anchor({ kind, id, part: 'head' }); if (!a || !h) return null; return scene.pick(r.left + a.x, r.top + (a.y + h.y) / 2 + dy); };
    for (const p of state.players) out[p.id] = at('player', p.id, 0);
    out.boss = at('boss', bossId, 0);
    out.empty = scene.pick(r.left + 8, r.top + r.height - 60);
    say('PICK ' + JSON.stringify(out));
    document.title = 'PICK ' + JSON.stringify(out);
  }, 1500);
}

if (q.get('hover')) {
  setTimeout(() => {
    scene.settle();
    const h = q.get('hover'), kind = h === 'boss' ? 'boss' : 'player', id = h === 'boss' ? bossId : h, c = document.getElementById('c'), r = c.getBoundingClientRect();
    const a = scene.anchor({ kind, id, part: 'feet' }), t = scene.anchor({ kind, id, part: 'head' });
    if (a && t) c.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + a.x, clientY: r.top + (a.y + t.y) / 2, buttons: 0, bubbles: true }));
  }, 1200);
}

// ?perf=1: after a moment, switch through every theme (dark and light, a few times) and print renderer.info for each into the title and #log.
if (q.get('perf') === 'boss') { // cycle bosses on one theme, and the players' loadouts, and print the GPU counts each time
  const out = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
  (async () => {
    await wait(1500);
    const ids = ['lich', 'gatekeeper', 'echo'];
    for (let i = 0; i < 12; i++) {
      scene.setState({ boss: { ...bossById(ids[i % 3]), hp: 0.7, beaten: false }, players: state.players.map((pl) => ({ ...pl, loadout: i % 2 ? { ...pl.loadout, head: 'gravelight-hood' } : pl.loadout })) });
      await wait(500);
      out.push(i + ' ' + JSON.stringify(scene.stats()));
    }
    document.title = 'PERF ' + JSON.stringify(out);
  })();
}
if (q.get('perf') === '1') {
  const out = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
  (async () => {
    await wait(1500);
    const snap = (tag) => out.push(tag + ' ' + JSON.stringify(scene.stats()));
    const rounds = Number(q.get('rounds') ?? 3);
    for (let round = 0; round < rounds; round++) for (const t of Object.keys(THEMES)) for (const s of ['dark', 'light']) {
      scene.setState({ theme: t, colorScheme: s, boss: { ...bossById(({ haunted: 'lich', glacier: 'sphinx', meadow: 'kraken', volcano: 'dragon' })[t]), hp: 0.7, beaten: false } });
      await wait(700);
      if (round === 0 || round === rounds - 1 || q.get('every')) snap('r' + round + ' ' + t + ' ' + s);
    }
    document.title = 'PERF ' + JSON.stringify(out); say(out.join('\n'));
  })();
}
