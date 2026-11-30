// Dev page: /pages/voxel.html. Shows voxel characters and bosses on a plain stage, lit like a scene.
//   Characters: ?player=ben|cleo|ada|all&equip=<item id>,...&clip=idle|stance|attack|hit|cheer|defeated|walk|sit
//               &speed=<units/s> (walk, default 1.6; a few ground tiles slide by so you can check the feet against the speed;
//               with &t= / &k= freeze, k is the gait phase 0..1)  &seat=<voxels> (sit, default 14; a block is drawn under the sitter)
//   Appearance: &look=<preset|json>  a preset (ben, cleo, ada, rand1..rand9, rand:<seed>), or a JSON appearance (partial is fine:
//               missing fields come from the player's default), or a comma list of presets, one per character (with
//               player=all or no player the list decides how many characters there are: &look=ben,rand1,rand2,rand3)
//               &body=standin uses the rig's plain stand-in body (it honours skin, hair colour, a few hairstyles, beard, glasses)
//   Mannequin:  &mannequin=1  the armor stand's wooden figure (no hair or face), wearing the same &equip= / default rags
//   Bosses:     ?boss=<id>&state=3|2|1|0&clip=idle|hit|attack|defeated
//   Camera:     &az=<radians, 0 = front>&pol=<radians from straight up>&dist=<units>&turntable=1
//   Look:       &scheme=dark|light   Freeze time: &t=<seconds> (and &k=<0..1> for one-shot clips; k alone also freezes)
//   Characters: &bare=1 (no default rags)  &reduced=1 (reduced motion)  &loop=1 (replay a one-shot every 2.5 s)
//               &strip=0,0.25,0.5,0.75,1 shows the first player once per k, side by side, frozen in &clip (a contact sheet)
//               &equip= takes catalog item ids with voxel art (items/) and the rig's demo items (demo-cap, demo-tunic,
//               demo-sword, demo-shield, demo-cape; see docs/ranked-game-voxel-art.md). The bar's item menu sets it.
// OWNER (after the foundation): vox-rig worker. Keep these params working; other workers screenshot with them.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createCharacter } from './character.js';
import { voxelBoss, voxelBossIds } from './bosses/index.js';
import { buildModel } from './model.js';
import { BOSS_VOXEL } from './contract.js';
import { itemById, defaultLoadout } from '../game/catalog.js';
import { defaultItemArt, registryItemIds, hasRealBody } from './rig/registry.js';
import { PLAYERS } from '../game/world.js';
import { FIELDS, optionsFor, defaultAppearance, validateAppearance } from '../game/appearance.js';
import { DEFAULT_SEAT, DEFAULT_WALK_SPEED } from './rig/clips.js';
import * as standin from './rig/standin-body.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) ? Number(q.get(k)) : d);
const scheme = q.get('scheme') === 'light' ? 'light' : 'dark';
const clip = q.get('clip') ?? 'idle';
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(scheme === 'light' ? 0xcfc8dc : 0x15121c);
scene.add(new THREE.HemisphereLight(scheme === 'light' ? 0xffffff : 0xc8c0ff, 0x302838, scheme === 'light' ? 1.8 : 1.3));
const sun = new THREE.DirectionalLight(0xfff2dd, 1.6); sun.position.set(3, 6, 5); scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(4, 48), new THREE.MeshLambertMaterial({ color: scheme === 'light' ? 0xb8b0c8 : 0x2a2436 }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);

const loadoutFor = () => {
  const l = q.get('bare') === '1' ? {} : defaultLoadout();
  for (const id of (q.get('equip') ?? '').split(',').filter(Boolean)) { const slot = itemById(id)?.slot ?? defaultItemArt(id)?.slot; if (slot) l[slot] = id; }
  return l;
};
const actors = [], characters = [];
const bar = document.getElementById('bar');
const link = (label, params) => { const a = document.createElement('a'); a.textContent = label; const u = new URLSearchParams(q); for (const [k, v] of Object.entries(params)) v == null ? u.delete(k) : u.set(k, v); a.href = '?' + u; bar.append(a); };
for (const p of [...PLAYERS.map((p) => p.id), 'all']) link(p, { player: p, boss: null });
for (const id of voxelBossIds()) link(id, { boss: id, player: null });
for (const c of ['idle', 'stance', 'attack', 'hit', 'cheer', 'defeated', 'walk', 'sit']) link(c, { clip: c });
if (!q.get('boss')) {
  link(q.get('mannequin') === '1' ? 'person' : 'mannequin', { mannequin: q.get('mannequin') === '1' ? null : '1' });
  for (const l of ['ben', 'cleo', 'ada', 'rand1', 'rand2', 'rand3', 'rand4']) link('look ' + l, { look: l });
}
{
  const sel = document.createElement('select'), ids = registryItemIds().sort();
  sel.append(new Option('equip...', ''));
  for (const id of ids) sel.append(new Option(id, id));
  sel.onchange = () => { const u = new URLSearchParams(q); u.set('equip', [...new Set([...(q.get('equip') ?? '').split(',').filter(Boolean), sel.value])].join(',')); location.search = u.toString(); };
  if (!q.get('boss')) bar.append(sel);
  const clear = document.createElement('a'); clear.textContent = 'clear'; const cu = new URLSearchParams(q); cu.delete('equip'); clear.href = '?' + cu; if (!q.get('boss')) bar.append(clear);
}
link(scheme === 'dark' ? 'light' : 'dark', { scheme: scheme === 'dark' ? 'light' : 'dark' });

let target = new THREE.Vector3(0, 0.8, 0), dist0 = 4;
const bossId = q.get('boss');
if (bossId) {
  const mod = voxelBoss(bossId);
  if (mod) {
    const state = num('state', 3), states = mod.states ?? {};
    const key = [state, 3, 2, 1, 0].find((s) => states[s]);
    const model = typeof states[key] === 'function' ? states[key]({ THREE }) : states[key];
    const built = buildModel(THREE, model, { scale: mod.voxel ?? BOSS_VOXEL });
    scene.add(built.root);
    const box = new THREE.Box3().setFromObject(built.root), size = box.getSize(new THREE.Vector3());
    target = new THREE.Vector3(0, size.y / 2, 0); dist0 = Math.max(size.x, size.y) * 2.2;
    actors.push({ update: (dt, t) => built.pose({ clip, t, k: num('k', (t % 1.5) / 1.5) }) });
  } else document.getElementById('info').textContent = 'no voxel art for boss ' + bossId;
} else {
  const strip = (q.get('strip') ?? '').split(',').filter(Boolean).map(Number);
  const looks = parseLooks(q.get('look'));
  const who = q.get('player');
  const many = !who || who === 'all';
  const ids = strip.length ? strip.map(() => (many ? 'ben' : who)) : many ? (looks.length > 1 ? looks.map((_, i) => PLAYERS[i % PLAYERS.length].id) : PLAYERS.map((p) => p.id)) : [who];
  const speed = num('speed', DEFAULT_WALK_SPEED), seat = num('seat', DEFAULT_SEAT);
  ids.forEach((id, i) => {
    const c = createCharacter({ THREE, player: id, appearance: looks.length ? looks[i % looks.length] : undefined, loadout: loadoutFor(), reducedMotion: q.get('reduced') === '1', mannequin: q.get('mannequin') === '1', ...(q.get('body') === 'standin' ? { body: standin } : null) });
    const off = (i - (ids.length - 1) / 2) * (strip.length ? 1.25 : 1.4), caz = num('az', 0); // along the camera's right axis
    c.root.position.set(off * Math.cos(caz), 0, -off * Math.sin(caz));
    scene.add(c.root);
    characters.push(c);
    if (clip === 'sit') { // a block to sit on, so you can see the hips meet the seat
      const blk = new THREE.Mesh(new THREE.BoxGeometry(24 / 32, seat / 32, 22 / 32), new THREE.MeshLambertMaterial({ color: scheme === 'light' ? 0x8a7aa8 : 0x4a4062 }));
      blk.position.set(0, seat / 64, -1 / 32); c.root.add(blk);
    }
    if (strip.length) c.pose(clip, { k: strip[i], speed, seat });
    else if (q.has('t') || q.has('k')) c.pose(clip, { t: num('t', 0), k: q.has('k') ? num('k', 0) : undefined, speed, seat });
    else if (clip !== 'idle') {
      const go = () => c.play(clip, { speed, seat }).then(() => { if (q.get('loop') === '1') setTimeout(go, 800); });
      go();
    }
    actors.push({ update: (dt) => c.update(dt) });
  });
  if (clip === 'walk') { // a treadmill: ground tiles slide back at the walking speed
    const tiles = [], mat = new THREE.MeshLambertMaterial({ color: scheme === 'light' ? 0x9a90b4 : 0x3a3150 });
    for (let i = 0; i < 12; i++) for (const x of [-1.6, 1.6]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.01, 0.12), mat); m.position.set(x, 0.006, 0); scene.add(m); tiles.push([m, i]); }
    actors.push({ update: (dt, time) => { for (const [m, i] of tiles) m.position.z = (((i * 0.6 - speed * time) % 7.2) + 7.2) % 7.2 - 3.6; } });
  }
  dist0 = strip.length ? 1.1 * strip.length + 2 : ids.length > 1 ? 5.5 : 3.6;
}

const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
const controls = new OrbitControls(camera, canvas);
controls.target.copy(target);
const az = num('az', 0), pol = num('pol', Math.PI / 2 - 0.25), dist = num('dist', dist0);
camera.position.set(target.x + Math.sin(pol) * Math.sin(az) * dist, target.y + Math.cos(pol) * dist, target.z + Math.sin(pol) * Math.cos(az) * dist);
controls.update();
controls.autoRotate = q.get('turntable') === '1';
const resize = () => { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

const frozen = q.has('t') || q.has('strip') || (q.has('k') && !q.get('boss'));
let t = num('t', 0), last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = frozen ? 0 : Math.min(0.1, (now - last) / 1000); last = now; t += dt;
  for (const a of actors) a.update(frozen ? 0 : dt, t);
  controls.update();
  renderer.render(scene, camera);
  const info = renderer.info.render;
  document.getElementById('info').textContent = `clip ${clip} · t ${t.toFixed(2)} · tris ${info.triangles} · calls ${info.calls}${characters.length ? ' · body ' + (hasRealBody() ? 'real' : 'stand-in') : ''}`;
});
window.__voxel = { scene, camera, renderer, characters };

// ---- &look= ----
function seeded(seed) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// A random but complete appearance: every field from its options (extras: none to three).
function randomLook(seed) {
  const r = seeded(seed * 2654435761), pick = (l) => l[Math.floor(r() * l.length)].id, out = { v: 1 };
  for (const [field, spec] of Object.entries(FIELDS)) {
    if (spec.kind === 'multi') { const l = optionsFor(field); out[field] = [...new Set(Array.from({ length: Math.floor(r() * 4) }, () => pick(l)))]; }
    else out[field] = pick(optionsFor(field));
  }
  return out;
}
function parseLooks(text) {
  if (!text) return [];
  const one = (s) => {
    s = s.trim();
    if (s[0] === '{') return validateAppearance(JSON.parse(s));
    const m = /^rand(?::|)(\d+)$/.exec(s);
    if (m) return randomLook(Number(m[1]));
    return defaultAppearance(s);
  };
  try { return text.trim()[0] === '{' ? [one(text)] : text.split(',').map(one); }
  catch (e) { document.getElementById('info').textContent = 'bad look: ' + e.message; return []; }
}
