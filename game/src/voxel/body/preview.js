// Dev harness for the body, independent of the rig: /src/voxel/body/preview.html
//   ?player=ben|cleo|ada|all  &rags=1 (wear the five rag items)  &hat=1 (hide hairTop)  &nohair=1  &noface=1  &blink=1 (eyes shut)
//   &az=<rad, 0 = front>  &pol=<rad from straight up>  &dist=<units>  &focus=head|body|<y in voxels>  &scheme=dark|light
//   &pose=idle|walk|swing|twist  (rotates arms and legs to check the joints)
//   appearance: any field of src/game/appearance.js as a parameter (&hair=long&hairColor=brown&facial=full-beard&eyewear=round&eyes=almond&skin=s7
//   &extras=freckles,blush ...) overrides the player's default look; &look=<json> sets several; &lineup=<field> (hair, facial, eyewear, eyes, brows, extras, skin, hairColor ...) shows one character per option of that field, side by side

import * as THREE from 'three';
import { Grid3, merge, toMesh } from '../engine.js';
import { VOXEL } from '../contract.js';
import { BONES, GRIDS, ANCHORS } from './skeleton.js';
import { baseGrids } from './base.js';
import { identityGrids, PLAYER_IDS } from './identity.js';
import { itemById } from '../../game/catalog.js';
import { FIELDS, DEFAULT_APPEARANCE, validateAppearance, optionsFor } from '../../game/appearance.js';

const items = import.meta.glob('../items/rag-*.js', { eager: true });
const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) ? Number(q.get(k)) : d);
const scheme = q.get('scheme') === 'light' ? 'light' : 'dark';
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(1);
const scene = new THREE.Scene();
scene.background = new THREE.Color(scheme === 'light' ? 0xcfc8dc : 0x15121c);
scene.add(new THREE.HemisphereLight(scheme === 'light' ? 0xffffff : 0xc8c0ff, 0x302838, scheme === 'light' ? 1.8 : 1.3));
const sun = new THREE.DirectionalLight(0xfff2dd, 1.6); sun.position.set(3, 6, 5); scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(4, 48), new THREE.MeshLambertMaterial({ color: scheme === 'light' ? 0xb8b0c8 : 0x2a2436 }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);

const ORDER = ['legs', 'feet', 'torso', 'belt'];
// the player's default look with the query's appearance fields on top
function lookOf(player) {
  const over = q.has('look') ? JSON.parse(q.get('look')) : {};
  for (const field of Object.keys(FIELDS)) if (q.has(field)) over[field] = FIELDS[field].kind === 'multi' ? q.get(field).split(',').filter(Boolean) : q.get(field);
  return validateAppearance(over, DEFAULT_APPEARANCE[player]);
}
function compose(look) {
  const grids = baseGrids(look), id = identityGrids(look);
  const kit = {};
  const layer = (set) => { for (const [b, g] of Object.entries(set)) merge(grids[b], g); };
  if (!q.has('nohair')) { layer(id.hair); if (!q.get('hat')) layer(id.hairTop); }
  if (!q.has('noface')) layer(q.has("blink") ? id.blink : id.face);
  const mods = Object.values(items).map((m) => m.default);
  if (q.get('rags') === '1') for (const slot of ORDER) for (const m of mods) if (itemById(m.id)?.slot === slot) for (const [b, fn] of Object.entries(m.worn ?? {})) merge(grids[b], fn(kit));
  return { grids, held: q.get('rags') === '1' ? mods.find((m) => m.held) : null };
}
function build(look) {
  const { grids, held } = compose(look);
  const root = new THREE.Group(), joints = {};
  for (const [name, b] of Object.entries(BONES)) {
    const j = new THREE.Group(); j.position.set(...b.at.map((v) => v * VOXEL));
    joints[name] = j;
    if (GRIDS[name]) j.add(toMesh(THREE, grids[name], { scale: VOXEL, origin: GRIDS[name].origin }));
  }
  for (const [name, b] of Object.entries(BONES)) (b.parent ? joints[b.parent] : root).add(joints[name]);
  if (held) {
    const a = ANCHORS.gripR, h = held.held;
    const m = toMesh(THREE, h.model({}), { scale: VOXEL, origin: h.grip });
    m.position.set(...a.at.map((v) => v * VOXEL));
    joints[a.bone].add(m);
  }
  const pose = q.get('pose') ?? 'idle';
  if (pose === 'walk') { joints.legR.rotation.x = 0.7; joints.legL.rotation.x = -0.7; joints.armR.rotation.x = -0.7; joints.armL.rotation.x = 0.7; joints.handR.rotation.x = -0.3; joints.handL.rotation.x = 0.3; }
  if (pose === 'swing') { joints.armR.rotation.x = -2.6; joints.armL.rotation.z = -1.2; joints.handR.rotation.x = -0.6; joints.legL.rotation.z = -0.5; joints.legR.rotation.x = 0.9; }
  if (pose === 'twist') { joints.torso.rotation.y = 0.5; joints.head.rotation.y = -0.6; joints.head.rotation.x = 0.25; joints.torso.rotation.x = 0.2; }
  return root;
}
const players = q.get('player') === 'all' || !q.has('player') ? PLAYER_IDS : [q.get('player')];
const looks = q.has('lineup')
  ? optionsFor(q.get('lineup')).map((o) => { const base = lookOf(players[0]), f = q.get('lineup'); return { ...base, [f]: FIELDS[f].kind === 'multi' ? [o.id] : o.id }; })
  : players.map(lookOf);
const ids = looks;
const gap = num('gap', 1.2);
ids.forEach((look, i) => { const r = build(look); r.position.x = (i - (ids.length - 1) / 2) * gap; scene.add(r); });

const focus = q.get('focus') ?? 'body';
const ty = focus === 'head' ? 35 : focus === 'body' ? 22 : Number(focus);
const target = new THREE.Vector3(0, ty * VOXEL, 0);
const dist = num('dist', focus === 'head' ? 1.7 : ids.length > 1 ? 1.5 + 1.1 * ids.length : 3.2);
const az = num('az', 0), pol = num('pol', Math.PI / 2 - 0.2);
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
camera.position.set(target.x + Math.sin(pol) * Math.sin(az) * dist, target.y + Math.cos(pol) * dist, target.z + Math.sin(pol) * Math.cos(az) * dist);
camera.lookAt(target);
const w = canvas.clientWidth, h = canvas.clientHeight;
renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
renderer.render(scene, camera);
document.getElementById('info').textContent = `tris ${renderer.info.render.triangles}`;
