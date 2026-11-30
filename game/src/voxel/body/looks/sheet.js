// Contact sheets for the appearance art (dev harness, independent of the rig):
//   /src/voxel/body/looks/sheet.html?set=hair|facial|eyewear|eyes|brows|extras|skins|skin|colors|players|heavy
//     &base=<json: fields of an appearance to start from>  &views=0,0.8,1.57,3.14 (azimuths in radians, 0 = front) or &az=  &cell=<px>  &cols=<n>  &scheme=dark|light
//     &only=<labels, comma separated>  &closeup=1 (a tighter crop on the face)  &blink=1 (eyes shut)  &hat=1 (hide hairTop)  &nohair=1  &nolabel=1 (no captions: for the game-distance sheets, cell=44 is about one screen pixel per voxel)
// Every cell is one head (neck, skull, hair, face) meshed with the engine at the bone's position.
import * as THREE from 'three';
import { toMesh, merge } from '../../engine.js';
import { GRIDS } from '../skeleton.js';
import { VOXEL } from '../../contract.js';
import { baseGrids } from '../base.js';
import { identityGrids } from '../identity.js';
import { STYLES, PALETTES, DEFAULT_APPEARANCE, validateAppearance, defaultAppearance } from '../../../game/appearance.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) ? Number(q.get(k)) : d);
const scheme = q.get('scheme') === 'light' ? 'light' : 'dark';
if (scheme === 'light') document.body.classList.add('light');
const baseLook = validateAppearance(JSON.parse(q.get('base') ?? '{}'), defaultAppearance('ben'));
const ids = (field) => (STYLES[field] ?? PALETTES[field]).map((o) => o.id);
const withField = (field, v) => ({ ...baseLook, [field]: v });

function cellsFor(set) {
  if (set === 'hair') return ids('hair').map((v) => [v, withField('hair', v)]);
  if (set === 'facial') return ids('facial').map((v) => [v, withField('facial', v)]);
  if (set === 'eyewear') return ids('eyewear').map((v) => [v, withField('eyewear', v)]);
  if (set === 'eyes') return ids('eyes').map((v) => [v, withField('eyes', v)]);
  if (set === 'brows') return ids('brows').map((v) => [v, withField('brows', v)]);
  if (set === 'extras') return [...ids('extras').map((v) => [v, withField('extras', [v])]), ['all', withField('extras', ids('extras'))]];
  if (set === 'players') return Object.keys(DEFAULT_APPEARANCE).map((p) => [p, defaultAppearance(p)]);
  if (set === 'skins') return ids('skin').map((v) => [v, withField('skin', v)]);
  if (set === 'colors') return ids('hairColor').map((v) => [v, withField('hairColor', v)]);
  if (set === 'eyecolors') return ids('eyeColor').map((v) => [v, withField('eyeColor', v)]);
  if (set === 'eyewearcolors') return ids('eyewearColor').map((v) => [v, withField('eyewearColor', v)]);
  if (set === 'skin') return ids('hairColor').flatMap((h) => ids('skin').map((s) => [h + ' ' + s, { ...baseLook, hairColor: h, skin: s }]));
  if (set === 'heavy') return [
    ['curly+full-beard+goggles', { ...baseLook, hair: 'curly', facial: 'full-beard', eyewear: 'goggles', extras: ids('extras') }],
    ['long+handlebar+aviator', { ...baseLook, hair: 'long', facial: 'handlebar', eyewear: 'aviator', extras: ['freckles', 'earring-left'] }],
    ['wavy+short-beard+sunglasses', { ...baseLook, hair: 'wavy', facial: 'short-beard', eyewear: 'sunglasses', brows: 'bushy' }],
  ];
  throw new Error('unknown set ' + set);
}

const set = q.get('set') ?? 'hair';
// views=<azimuths in radians, comma separated>: every item is drawn once per view (side by side)
const views = (q.get('views') ?? q.get('az') ?? '0').split(',').map(Number);
const only = q.get('only')?.split(',');
const cells = cellsFor(set).filter(([label]) => !only || only.includes(label)).flatMap(([label, look]) => views.map((az) => [views.length > 1 ? label + ' ' + az : label, look, az]));
const skinSheet = set === 'skin';
const cols = num('cols', skinSheet ? 10 : Math.min(cells.length, 4 * views.length));
const rows = Math.ceil(cells.length / cols);
const cell = num('cell', skinSheet ? 96 : 260);
const closeup = q.has('closeup');
const spanY = closeup ? 27 : 34; // voxels shown per cell (vertically; cells are square)
const px = cell / (spanY * VOXEL), labelH = skinSheet || q.has('nolabel') ? 0 : 16;
const W = cols * cell, H = rows * (cell + labelH);
const canvas = document.getElementById('c');
canvas.width = W; canvas.height = H; canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
const scene = new THREE.Scene();
scene.background = new THREE.Color(scheme === 'light' ? 0xcfc8dc : 0x15121c);
scene.add(new THREE.HemisphereLight(scheme === 'light' ? 0xffffff : 0xc8c0ff, 0x302838, scheme === 'light' ? 1.8 : 1.3));
const sun = new THREE.DirectionalLight(0xfff2dd, 1.6); sun.position.set(3, 6, 5); scene.add(sun);
// a narrow perspective camera far away stands in for an orthographic one (the engine's outline hull wants a perspective camera)
const FOV = 8, dist = (H / px) / (2 * Math.tan(FOV * Math.PI / 360));
const cam = new THREE.PerspectiveCamera(FOV, W / H, 0.1, dist * 3);
cam.position.set(W / 2 / px, -H / 2 / px, dist); cam.lookAt(W / 2 / px, -H / 2 / px, 0);

const wrap = document.getElementById('wrap');
cells.forEach(([label, look, azv], i) => {
  const col = i % cols, row = Math.floor(i / cols);
  const g = baseGrids(look).head, id = identityGrids(look);
  if (!q.has('nohair')) { merge(g, id.hair.head); if (!q.has('hat')) merge(g, id.hairTop.head); }
  merge(g, q.has('blink') ? id.blink.head : id.face.head);
  const o = GRIDS.head.origin;
  const mesh = toMesh(THREE, g, { scale: VOXEL, origin: o });
  const holder = new THREE.Group();
  // the joint is at the model's y = 26; the cell shows y 23..57 (or the face, y 26..46)
  const midY = closeup ? 35 : 39.5;
  holder.position.set((col + 0.5) * cell / px, -(row * (cell + labelH) + cell / 2) / px, 0);
  mesh.position.y = -(midY - 26) * VOXEL;
  holder.rotation.y = azv;
  holder.add(mesh); scene.add(holder);
  if (labelH) {
    const d = document.createElement('div'); d.className = 'l'; d.textContent = label;
    d.style.left = (col + 0.5) * cell + 'px'; d.style.top = row * (cell + labelH) + cell + 1 + 'px'; wrap.appendChild(d);
  }
});
renderer.render(scene, cam);
document.title = 'sheet ' + set + ' tris ' + renderer.info.render.triangles;
