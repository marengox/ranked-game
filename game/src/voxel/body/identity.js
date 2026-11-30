// What makes a player themselves: hair, hairTop, face and blink for an appearance (src/game/appearance.js), drawn on the head
// grid (see README for the face's rows and columns). Skin and the body are shared by everyone (base.js, tinted by the skin tone).
//   identityGrids(appearanceOrPlayerId) -> { hair, hairTop, face, blink }, each { head: Grid3 } (fresh copies)
//     A player id maps to defaultAppearance(id) (the demo players' looks, or one derived from the id); an object is validated (validateAppearance, missing
//     fields from Ben's default) and throws on a bad option. The parts:
//   hair     the low hair: sideburns, the back, the nape, long hair's curtains (y < HAT_LINE, no spikes). Always painted unless an item hides all hair.
//   hairTop  the crown: the hair at y >= HAT_LINE (top, fringe, a bun, a crest) plus EVERY spike voxel, wherever it sits. Disjoint
//            from hair (hair + hairTop is the whole hairstyle). The rig paints it unless an item hides hair ('top' or 'all'), so a cap
//            leaves the sideburns and nape and never lets a spike poke through. Every voxel connects to the skull.
//   face     eyes, brows, nose, cheeks, mouth, extras (freckles, blush, beauty mark, scars, earrings), facial hair and eyewear.
//            Painted over the skull's front surface (or one or two voxels proud of it), so a helm with hides.face covers it all.
//   blink    the face with the eyes shut (the rig diffs it against face and flashes it in idle): the same grid except the eye cells.
// The drawing is in looks/ (one module per feature: hair, eyes + brows, facial hair, eyewear, extras; tones.js has the colours).
import { validateAppearance, defaultAppearance, DEFAULT_APPEARANCE } from '../../game/appearance.js';
import { buildLooks } from './looks/index.js';
import { HAT_LINE } from './looks/hair.js';

export { HAT_LINE };
export const PLAYER_IDS = Object.freeze(Object.keys(DEFAULT_APPEARANCE));

export function identityGrids(who) {
  let a;
  if (typeof who === 'string') {
    if (!who) throw new Error('identityGrids: no player');
    a = defaultAppearance(who); // the demo players' looks, or one derived from any other id
  } else a = validateAppearance(who);
  const { hair, hairTop, face, blink } = buildLooks(a);
  return { hair: { head: hair }, hairTop: { head: hairTop }, face: { head: face }, blink: { head: blink } };
}
