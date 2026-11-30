// The base body every player shares: skin plus plain underclothes (a pale linen undershirt with short sleeves and
// grey-blue shorts), so an empty slot still looks decent. Skin is the RAMPS 'skin' material; clothes are '#hex'
// colours (the mesher scales them by face direction). Hair and faces are identity (identity.js), not base.
// The skin tone (an appearance's skin, default s3 = the 'skin' ramp, the original) tints the skin, neck and inner ears.
import { merge } from '../engine.js';
import { GRIDS } from './skeleton.js';
import { boneFrame, inter, grow, above, below } from './space.js';
import { skull, ears, neck, torso, pelvis, arm, fist, leg, SLEEVE_END, SHORTS_END } from './anatomy.js';
import { skinTone } from './looks/tones.js';
import { DEFAULT_APPEARANCE, PALETTES, derivedAppearance } from '../../game/appearance.js';

export const SKIN = 'skin';
export const NECK = '#d99a6c';       // the neck sits in the chin's shadow (default tone; see skinTone for the others)
export const EAR_IN = '#cf8a60';     // inner ear
export const LINEN = '#f0e9d6', LINEN_D = '#bdb59f';
export const SMALLS = '#8f99ae', SMALLS_D = '#707a91';

function build(bone, tone) {
  const f = boneFrame(bone), g = f.grid(), SKIN = tone.skin;
  const s = { armR: -1, armL: 1, handR: -1, handL: 1, legR: -1, legL: 1 }[bone];
  if (bone === 'head') {
    f.fill(g, tone.neck, neck);
    f.fill(g, SKIN, skull);
    f.fill(g, SKIN, ears);
    for (const e of [-1, 1]) f.dot(g, tone.earIn, e * 11, 34, 0); // the inner ear (the outermost voxel of each ear)
  } else if (bone === 'torso') {
    f.fill(g, LINEN, inter(torso, above(15)));
    f.fill(g, SMALLS, inter(torso, below(15)));                  // under the undershirt's hem: the shorts
    f.fill(g, LINEN_D, inter(torso, above(15), below(16)));      // the hem row
    f.fill(g, LINEN_D, inter(torso, above(24), grow(neck, 1.2))); // the collar ring round the neck
  } else if (bone === 'hips') {
    f.fill(g, SMALLS, pelvis);
  } else if (bone === 'armR' || bone === 'armL') {
    f.fill(g, SKIN, arm(s));
    f.fill(g, LINEN, inter(arm(s), above(SLEEVE_END)));
    f.fill(g, LINEN_D, inter(arm(s), above(SLEEVE_END), below(SLEEVE_END + 1)));
  } else if (bone === 'handR' || bone === 'handL') {
    f.fill(g, SKIN, fist(s));
    f.dot(g, SKIN, s * 7.5, 15.5, 2.5); // thumb (inner side, front)
  } else if (bone === 'legR' || bone === 'legL') {
    f.fill(g, SKIN, leg(s));
    f.fill(g, SMALLS, inter(leg(s), above(SHORTS_END)));
    f.fill(g, SMALLS_D, inter(leg(s), above(SHORTS_END), below(SHORTS_END + 1)));
  }
  return g;
}

const cache = new Map();
// baseGrids(appearance?) -> { [bone]: Grid3 }, every grid exactly GRIDS[bone].size (a fresh copy each call). appearance: an
// appearance object (its skin), a player id (that player's default skin) or nothing (the default tone, s3).
export function baseGrids(appearance) {
  const skin = typeof appearance === 'string' ? (DEFAULT_APPEARANCE[appearance]?.skin ?? (PALETTES.skin.some((s) => s.id === appearance) ? appearance : derivedAppearance(appearance).skin)) : appearance?.skin ?? 's3';
  const tone = skinTone(skin);
  if (!cache.has(skin)) cache.set(skin, Object.fromEntries(Object.keys(GRIDS).map((b) => [b, build(b, tone)])));
  return Object.fromEntries(Object.entries(cache.get(skin)).map(([b, g]) => [b, { w: g.w, h: g.h, d: g.d, v: g.v.slice() }]));
}
