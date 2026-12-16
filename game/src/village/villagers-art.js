// The swallow fountain's enamel, warm ochre and plum shadows. Shapes in
// character voxels, sole 0, chin 26, +Z forward. One mesh per moving piece,
// including whatever its owner is carrying.
import * as THREE from 'three';
import { VOXEL } from '../voxel/contract.js';
import { toGeometry } from '../voxel/engine.js';
import { sculpt, darken, lighten } from '../home/art/lib/furniture-b.js';

const ink = '#251f37', leather = '#693837', brass = '#e99b34', gold = '#ffda69', flax = '#fff0c5';
const plum = '#623258', red = '#d34532', jade = '#17868a', blue = '#315d80', navy = '#2c3d61';
const outfits = {
  // face, hair, coat, trim
  guild: ['#be7248', '#46283a', plum, brass],
  tavern: ['#ffbd83', '#a84326', red, flax],
  stable: ['#8e4b37', '#291f32', '#48643e', '#ff922e'],
  library: ['#eaa370', '#f3d9ac', '#503984', jade],
  market: ['#a75b3f', '#542737', jade, '#cfcb63'],
  forge: ['#c67950', '#665064', '#863332', '#8499ab'],
  harbour: ['#f8ac76', '#713329', blue, brass],
  fountain: ['#a55c46', '#302138', '#cc3d32', gold],
};

function meshPart(s, pivot) {
  return toGeometry(THREE, s.grid, {
    scale: VOXEL, origin: pivot.map((n, i) => n - s.min[i]), ao: false, outline: false, eps: 0,
  });
}

function head(kind, skin, hair, coat, trim) {
  const s = sculpt(-13, 26, -12, 13, 58, 13), { box } = s;
  const shade = darken(hair, 0.26), cheek = darken(skin, 0.14);
  // Crop the cheeks in two steps. Two pixels for each eye and a glint.
  box(-7, 28, -7, 7, 42, 7, skin);
  box(-6, 27, -6, 6, 39, 8, skin);
  box(-4, 26, -4, 4, 28, 7, cheek);
  box(-1, 31, 8, 1, 33, 9, lighten(skin, 0.15));
  box(-1, 29, 8, 2, 30, 9, leather);
  box(-7, 31, -8, 7, 44, -3, shade);
  box(-8, 39, -7, 8, 44, 8, hair);
  box(-6, 43, -5, 6, 46, 6, lighten(hair, 0.08));
  box(-5, 37, 7, -1, 42, 9, hair);
  for (const sign of [-1, 1]) {
    const x = 3 * sign;
    box(x - 1, 32, 8, x + 1, 35, 9, ink);
    box(x, 34, 8, x + 1, 35, 9, flax);
    box(x - 2, 36, 8, x + 2, 37, 9, shade);
    box(x + sign - 1, 30, 8, x + sign + 1, 31, 9, cheek);
    box(7 * sign - 1, 33, -6, 7 * sign + 1, 41, 6, hair);
    box(8 * sign - 1, 31, -1, 8 * sign + 1, 35, 2, skin);
  }
  if (kind === 'library' || kind === 'forge') {
    // A pair of reading glasses, or thick blue furnace goggles pushed up.
    const y = kind === 'forge' ? 39 : 33;
    box(-2, y, 9, 2, y + 1, 10, brass);
    for (const x of [-3, 3]) {
      box(x - 2, y - 2, 9, x + 2, y + 3, 10, brass);
      box(x - 1, y - 1, 9, x + 1, y + 2, 10, kind === 'forge' ? navy : 0);
    }
  }
  if (kind === 'forge' || kind === 'harbour') {
    box(-6, 26, 5, 6, 30, 9, hair);
    box(-4, 24, 6, 4, 28, 10, shade);
    box(-2, 23, 7, 2, 28, 10, hair);
    box(-1, 29, 8, 1, 30, 9, ink);
  }
  switch (kind) {
    case 'guild': // swept cap and a split white quill
      box(-9, 40, -8, 9, 43, 9, trim);
      box(-8, 43, -9, 9, 46, 8, coat);
      box(-6, 46, -8, 7, 48, 5, coat);
      for (let i = 0; i < 5; i++) box(6 + i, 42 + i * 2, 4 - i, 8 + i, 45 + i * 2, 7 - i, i === 2 ? gold : flax);
      break;
    case 'tavern': // auburn bun bound with a striped kerchief
      box(-5, 38, -12, 5, 48, -5, hair);
      box(-3, 47, -11, 3, 50, -6, lighten(hair, 0.15));
      box(-9, 39, -8, 9, 42, 9, flax);
      box(-9, 40, -8, 9, 41, 9, coat);
      box(-11, 38, 2, -7, 44, 6, coat);
      break;
    case 'stable':
    case 'harbour': {
      const straw = kind === 'stable';
      const felt = straw ? '#d59851' : trim;
      box(-12, 40, -11, 12, 42, 12, felt);
      box(-9, 42, -8, 9, 46, 9, straw ? leather : '#ffb928');
      box(-7, 44, -7, 7, 48, 7, felt);
      if (straw) {
        box(10, 42, -9, 12, 45, 9, felt);
        box(-12, 42, -9, -10, 45, 9, felt);
      } else box(-10, 37, -10, 10, 41, -6, felt);
      break;
    }
    case 'library': // bent scholar's hat
      box(-11, 40, -10, 11, 42, 11, ink);
      for (let i = 0; i < 6; i++) box(-9 + 2 * i, 42 + i * 2, -9 + i, 9, 45 + i * 2, 9 - i, i === 1 ? trim : coat);
      box(4, 54, -2, 11, 56, 3, coat);
      box(9, 51, -1, 12, 54, 2, gold);
      break;
    case 'market':
      box(-9, 39, -9, 9, 44, 8, trim);
      box(-7, 44, -7, 7, 47, 6, '#849335');
      for (const x of [-8, 0, 7]) {
        box(x - 2, 39, 8, x + 2, 43, 10, x ? flax : red);
        box(x - 1, 40, 10, x + 1, 42, 11, brass);
      }
      break;
    case 'forge':
      box(-5, 43, -6, 5, 48, 5, shade);
      box(-3, 47, -5, 3, 50, 3, hair);
      box(-4, 46, -7, 4, 47, 5, brass);
      break;
    case 'fountain':
      box(-9, 29, -10, 9, 44, -5, coat);
      for (const x of [-8, 8]) box(x - 1, 30, -8, x + 1, 42, 8, coat);
      box(-9, 39, -9, 9, 44, 9, coat);
      box(-7, 44, -8, 7, 47, 7, coat);
      box(-4, 47, -6, 4, 50, 3, coat);
      box(-2, 50, -6, 2, 53, -2, trim);
  }
  return meshPart(s, [0, 26, 0]);
}

function outfit(kind) {
  const [skin, hair, coat, trim] = outfits[kind];
  const body = sculpt(-8, 9, -8, 8, 28, 8);
  const { box } = body;
  box(-6, 13, -4, 6, 26, 5, coat);
  box(-7, 10, -5, 7, 16, 6, darken(coat, 0.17));
  box(-7, 10, -5, 7, 11, 6, trim);
  box(-7, 16, -5, 7, 18, 6, leather);
  box(-2, 16, 6, 2, 18, 7, brass);
  box(-7, 23, -5, 7, 26, 6, trim);
  box(-2, 21, 5, 2, 25, 7, trim);
  box(-1, 22, 6, 1, 24, 7, gold);
  if (['market', 'tavern', 'forge'].includes(kind)) {
    const bib = kind === 'forge' ? leather : flax;
    box(-4, 13, 5, 4, 23, 6, bib);
    box(-6, 10, 6, 6, 17, 7, bib);
    box(-4, 12, 7, 4, 15, 8, darken(bib, 0.17));
    box(-1, 23, -6, 1, 26, -4, trim);
    box(-6, 15, -7, 6, 19, -5, bib);
  } else {
    box(-7, 13, -6, 7, 25, -4, darken(coat, 0.1));
    box(-7, 13, -7, 7, 15, -5, trim);
    for (let i = 0; i < 5; i++) box(3 - i * 2, 20 - i * 2, -7, 6 - i * 2, 24 - i * 2, -5, leather);
    box(-7, 11, -8, 0, 17, -5, '#a45b33');
    box(-5, 14, -8, -3, 16, -7, brass);
  }
  const leg = sculpt(-3, 0, -3, 3, 14, 6);
  leg.box(-2, 2, -2, 2, 14, 3, navy);
  leg.box(-3, 0, -3, 3, 7, 3, leather);
  leg.box(-3, 0, 1, 3, 4, 6, leather);
  leg.box(-3, 0, -3, 3, 1, 6, ink);
  leg.box(-3, 6, -3, 3, 7, 3, brass);

  function sleeve(carry) {
    const arm = sculpt(-5, 5, -5, 5, 27, 12);
    const { box } = arm;
    box(-3, 16, -3, 3, 26, 3, coat);
    box(-3, 17, -3, 3, 19, 3, trim);
    box(-2, 13, -2, 2, 17, 3, skin);
    if (carry) {
      switch (kind) {
        case 'fountain': // brass lantern, panes lit under the eaves
          box(-1, 11, 2, 1, 16, 6, ink);
          box(-3, 6, 2, 3, 13, 8, brass);
          box(-3, 7, 2, 3, 12, 8, gold);
          box(-2, 8, 8, 2, 11, 9, flax);
          break;
        case 'library':
        case 'guild':
          box(-3, 12, 2, 3, 21, 6, leather);
          box(-2, 13, 2, 3, 20, 6, flax);
          box(-3, 12, 5, 3, 21, 6, coat);
          box(-2, 17, 6, 2, 19, 7, gold);
          break;
        case 'tavern':
          box(-3, 13, 3, 3, 20, 9, '#91522b');
          box(-3, 17, 3, 3, 18, 9, brass);
          box(-3, 20, 3, 3, 22, 9, flax);
          break;
        case 'stable':
        case 'market':
          box(-2, 14, 3, 2, 19, 7, kind === 'stable' ? '#ff922e' : red);
          box(0, 19, 4, 3, 21, 6, '#92b03f');
          break;
        case 'harbour':
          box(-1, 8, 3, 1, 16, 5, flax);
          box(-2, 8, 2, 2, 13, 6, red);
          box(-2, 10, 2, 2, 12, 6, flax);
          break;
        case 'forge':
          box(-3, 12, -3, 3, 18, 4, leather);
          box(-3, 17, -3, 3, 18, 4, brass);
      }
    }
    return meshPart(arm, [0, 25, 0]);
  }
  return {
    head: head(kind, skin, hair, coat, trim), coat: meshPart(body, [0, 0, 0]),
    leg: meshPart(leg, [0, 14, 0]), sleeve: sleeve(false), hand: sleeve(true),
  };
}

// Only residents in walking range of the camera need figures. Share the
// wardrobe (including geometry) across villages, never across scenes.
export function createWardrobe() {
  const kits = new Map();
  const cloth = new THREE.MeshLambertMaterial({ vertexColors: true });
  const shade = new THREE.MeshBasicMaterial({ transparent: true, color: 0x211824, opacity: 0.24, depthWrite: false });
  const disc = new THREE.CircleGeometry(0.3, 16);
  const mat = sculpt(-8, 0, -8, 8, 4, 8);
  mat.box(-8, 0, -8, 8, 3, 8, plum);
  mat.box(-8, 1, -8, 8, 2, 8, brass);
  mat.box(-7, 3, -7, 7, 4, 7, red);
  const cushion = meshPart(mat, [0, 0, 0]);

  function dress(kind) {
    if (!kits.has(kind)) kits.set(kind, outfit(kind));
    const kit = kits.get(kind), root = new THREE.Group(), body = new THREE.Group();
    const seat = new THREE.Mesh(cushion, cloth);
    seat.receiveShadow = true;
    root.add(body, seat);
    function piece(id, x, y) {
      const mesh = new THREE.Mesh(kit[id], cloth);
      mesh.position.set(x * VOXEL, y * VOXEL, 0);
      mesh.receiveShadow = mesh.castShadow = true;
      body.add(mesh);
      return mesh;
    }
    piece('coat', 0, 0);
    const head = piece('head', 0, 26);
    const left = piece('leg', 3, 14), right = piece('leg', -3, 14);
    const sleeve = piece('sleeve', 9, 25), hand = piece('hand', -9, 25);
    const shadow = new THREE.Mesh(disc, shade);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    shadow.renderOrder = 1;
    root.add(shadow);
    return { root, body, seat, head, left, right, sleeve, hand, shadow };
  }

  function dispose() {
    for (const kit of kits.values()) for (const geo of Object.values(kit)) geo.dispose();
    kits.clear();
    cushion.dispose();
    disc.dispose();
    shade.dispose();
    cloth.dispose();
  }
  return { dress, dispose };
}
