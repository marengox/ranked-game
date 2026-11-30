// Dev harness: the real rig (createCharacter) with an appearance, gear and a clip, to check hair under capes, hoods and helms.
//   /src/voxel/body/looks/gear.html?equip=gravelight-hood,demo-cape&clip=idle|attack|hit|cheer|defeated&t=<s>&k=<0..1>
//     &hair=long&hairColor=brown&facial=...&skin=s7&extras=freckles,blush  (any appearance field; &look=<json>; player=ben|cleo|ada for the base look)
//     (test-top-cap = a cap that hides only the crown, test-visor = hides the face: harness items)
//     &lineup=<field> (one character per option)  &lineupOnly=a,b,c  &az=<rad>  &dist=<units>  &focus=head|body|<y voxels>  &gap=<units>  &scheme=light  &bare=1 (no rags)
import * as THREE from 'three';
import { createCharacter } from '../../character.js';
import { itemById, defaultLoadout } from '../../../game/catalog.js';
import { defaultItemArt } from '../../rig/registry.js';
import { VOXEL } from '../../contract.js';
import { FIELDS, DEFAULT_APPEARANCE, validateAppearance, optionsFor } from '../../../game/appearance.js';

// Harness-only items (not in the catalog): test-top-cap leaves the low hair showing (hides 'top'), test-visor hides the face.
const TEST_ITEMS = {
  'test-top-cap': {
    id: 'test-top-cap', slot: 'head', hides: { hair: 'top' },
    worn: { head: (kit) => kit.shell((x, y) => y >= 14, 2, (x, y) => (y > 16 ? 'cap' : 'leather')) },   // grid y 14 = model y 37, the hat line
  },
  'test-visor': {
    id: 'test-visor', slot: 'face', hides: { face: true },
    worn: { head: (kit) => kit.shell((x, y) => y >= 7 && y <= 14, 1, 'iron') },
  },
};
const itemArt = (id) => TEST_ITEMS[id] ?? defaultItemArt(id);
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
const ground = new THREE.Mesh(new THREE.CircleGeometry(8, 48), new THREE.MeshLambertMaterial({ color: scheme === 'light' ? 0xb8b0c8 : 0x2a2436 }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);

const lookOf = (over0 = {}) => {
  const over = { ...(q.has('look') ? JSON.parse(q.get('look')) : {}), ...over0 };
  for (const field of Object.keys(FIELDS)) if (q.has(field) && !(field in over0)) over[field] = FIELDS[field].kind === 'multi' ? q.get(field).split(',').filter(Boolean) : q.get(field);
  return validateAppearance(over, DEFAULT_APPEARANCE[q.get('player') ?? 'ben']);
};
const loadout = (q.get('bare') === '1' ? {} : defaultLoadout());
for (const id of (q.get('equip') ?? '').split(',').filter(Boolean)) { const slot = itemById(id)?.slot ?? itemArt(id)?.slot; if (slot) loadout[slot] = id; }

let looks = [lookOf()];
if (q.has('lineup')) {
  const f = q.get('lineup'), only = q.get('lineupOnly')?.split(',');
  looks = optionsFor(f).filter((o) => !only || only.includes(o.id)).map((o) => lookOf({ [f]: FIELDS[f].kind === 'multi' ? [o.id] : o.id }));
}
const gap = num('gap', 1.0), chars = [];
looks.forEach((look, i) => {
  const c = createCharacter({ THREE, player: q.get('player') ?? 'ben', appearance: look, loadout, itemArt, reducedMotion: q.has('reduced') });
  const off = (i - (looks.length - 1) / 2) * gap, az = num('az', 0);
  c.root.position.set(off * Math.cos(az), 0, -off * Math.sin(az));
  scene.add(c.root); chars.push(c);
  c.pose(q.get('clip') ?? 'idle', { t: num('t', 0.2), k: q.has('k') ? num('k', 0) : undefined });
});
const focus = q.get('focus') ?? 'body';
const ty = focus === 'head' ? 35 : focus === 'body' ? 22 : Number(focus);
const target = new THREE.Vector3(0, ty * VOXEL, 0);
const dist = num('dist', focus === 'head' ? 1.7 : 1.5 + 1.0 * looks.length);
const az = num('az', 0), pol = num('pol', Math.PI / 2 - 0.2);
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
camera.position.set(target.x + Math.sin(pol) * Math.sin(az) * dist, target.y + Math.cos(pol) * dist, target.z + Math.sin(pol) * Math.cos(az) * dist);
camera.lookAt(target);
const w = canvas.clientWidth, h = canvas.clientHeight;
renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
renderer.render(scene, camera);
document.getElementById('info').textContent = 'tris ' + renderer.info.render.triangles + ' (' + chars.length + ' characters)';
