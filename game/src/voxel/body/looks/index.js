// An appearance (src/game/appearance.js) drawn as voxels on the head grid: hair, hairTop, face (eyes, brows, nose, cheeks,
// mouth, extras, facial hair, eyewear) and the blink. Pure; identity.js is the public entry (identityGrids).
import { FACE } from '../anatomy.js';
import { skinTone, hairShades, eyeHex, eyewearHex } from './tones.js';
import { buildHair } from './hair.js';
import { paintEyes, paintBrows } from './eyes.js';
import { paintFacial } from './facial.js';
import { paintEyewear } from './eyewear.js';
import { paintExtras } from './extras.js';
import { f, facePaint, copy } from './surface.js';

export { HAIR_IDS } from './hair.js';
export { EYE_IDS, BROW_IDS, eyeCells, browCells } from './eyes.js';
export { FACIAL_IDS } from './facial.js';
export { EYEWEAR_IDS } from './eyewear.js';
export { EXTRA_IDS } from './extras.js';
export { skinTone, hairShades } from './tones.js';

const MOUTH_ROW = FACE.mouthRow;

export function buildFace(a, closed = false) {
  const tone = skinTone(a.skin), shades = hairShades(a.hairColor), g = f().grid();
  paintEyes(g, a.eyes, { iris: eyeHex(a.eyeColor), tone, closed });
  paintBrows(g, a.brows, shades.dark);
  for (const s of [-1, 1]) for (const c of [5, 6]) facePaint(g, s * c, FACE.noseRow, tone.cheek);   // cheeks
  facePaint(g, 0, FACE.noseRow, tone.nose, 1);                    // the nose sticks out one voxel
  facePaint(g, 0, FACE.noseRow - 1, tone.nose);                   // and shades the face below it
  for (const c of [-1, 0, 1]) facePaint(g, c, MOUTH_ROW, tone.mouthD);   // a small smile
  for (const c of [-2, 2]) facePaint(g, c, MOUTH_ROW + 1, tone.mouth);
  paintExtras(g, a.extras, tone);
  paintFacial(g, a.facial, { hair: shades.mat, stubble: tone.stubble });
  paintEyewear(g, a.eyewear, eyewearHex(a.eyewearColor));
  return g;
}

const hairCache = new Map(), faceCache = new Map();
const MAX = 300;
const remember = (map, key, make) => {
  if (!map.has(key)) { if (map.size >= MAX) map.clear(); map.set(key, make()); }
  return map.get(key);
};
// buildLooks(appearance) -> { hair, hairTop, face, blink } head-sized grids (fresh copies; a complete, valid appearance)
export function buildLooks(a) {
  const hairParts = remember(hairCache, a.hair + '|' + a.hairColor, () => buildHair(a.hair, hairShades(a.hairColor)));
  const key = [a.hair, a.hairColor, a.facial, a.eyewear, a.eyewearColor, a.eyes, a.eyeColor, a.brows, a.skin, [...a.extras].sort().join('+')].join('|');
  const { face, blink } = remember(faceCache, key, () => ({ face: buildFace(a), blink: buildFace(a, true) }));
  return { hair: copy(hairParts.hair), hairTop: copy(hairParts.hairTop), face: copy(face), blink: copy(blink) };
}
