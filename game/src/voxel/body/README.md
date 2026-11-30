# The voxel body: anatomy notes for item artists

Every player shares one base body (skin plus an undershirt and shorts). Worn items paint into the same bone grids, over
the base, so an item is "the body, one or two voxels thicker, in other materials". This file says where everything is.
Numbers are character voxels in **model space**: origin on the ground between the feet, +x = the character's LEFT
(the viewer's right when he faces you), +y up, +z forward. The character is 44 voxels tall (sole y = 0, chin y = 26,
top of the skull y = 44). The code is in this folder: `skeleton.js` (joints, grids, anchors), `anatomy.js` (the body
parts as shapes), `space.js` (drawing helpers), `base.js`, `identity.js`, `rags.js` (shared by the rag items).

## Drawing in model space (do this, not grid coordinates)

Each bone's grid has its own origin, so converting by hand is error-prone. Draw in model space with a frame:

```js
import { boneFrame, grow, sub, inter, above, below, sdBox } from '../body/space.js';
import { torso, skull, arm, leg, foot } from '../body/anatomy.js';

const f = boneFrame('torso');           // f.grid() is an empty Grid3 of exactly GRIDS.torso.size
const g = f.grid();
f.fill(g, '#4469ba', grow(torso, 1));   // every voxel whose centre is within 1 voxel of the torso: a layer that hugs the body
f.fill(g, '#acc4ff', inter(grow(torso, 1), above(22)));      // shapes combine: inter, union, sub (a minus b), above(y) / below(y)
f.dot(g, '#ffffff', -3.5, 20.5, 6.5);   // the voxel containing a model point (use voxel centres: x.5 on the body lattice)
f.fillWhere(g, '#fff', (x, y, z) => ...); // a boolean test in model space
```

Shapes are signed distance functions `(x, y, z) -> distance` (negative inside): `sdBox` (rounded box), `sdEll`, `sdCap`
(tapered capsule), `sdCylY`, `grow(s, n)`, `shell(s, n)`, `union`, `inter`, `sub`, `mirrorShape`. The body parts
(`skull`, `ears`, `neck`, `torso`, `pelvis`, `arm(s)`, `fist(s)`, `leg(s)`, `foot(s)`; s = -1 right side, +1 left) are
exported from `anatomy.js`; `grow(torso, 1)` is the usual tunic. Left and right limbs are symmetric, so write one
function of `s` instead of mirroring grids.

Materials: the pixel engine's ramps (`'skin'`, `'hairR'`, `'inkhair'`, `'blond'`, `'gold'`, ...) or `'#rrggbb'`. Use the 2D
art's true hex values (`assets/body/materials.js` has the item ramps) and do not darken them: the engine shades faces by
direction, adds ambient occlusion and an outline. Single-voxel noise costs triangles and aliases at game distance
(~13 units, a bit over 1 screen pixel per voxel): prefer blocks, bands and clean planes.

## Lattice, grids and layers

- Joints sit on integer voxel corners, so at rest all grids share one lattice, **except the head**, which is odd wide:
  its centre column is x in [-0.5, 0.5) (grid column 13) so the nose, mouth and goatee have a centre line.
- Painting order per bone: base body, hair (hairTop first hidden by a cap), face, then worn items in slot order (later
  wins). Items only add voxels (or erase with `0`); they never need to repaint the skin under them.
- Every grid has ~2 voxels of room around the body part: a layer can be 2 thick, no more. Bigger things (wings, capes,
  tall hats, held weapons) are `attached` / `held` models on an anchor.
- Do not leave voxels floating: every voxel must touch (6-neighbour) the body or another voxel of the item. The test
  `test/voxel-body.test.js` merges your grid onto the bare body and requires one connected piece.
- Joints overlap on purpose (an arm grid reaches 1 voxel into the hand's, the leg 3 voxels up into the hips, the neck
  into the torso), so limbs rotate without gaps. Keep your layer's ends overlapping the same way: do not end a sleeve
  or a trouser leg exactly at a joint plane.

## Bones, grids and joints (model space)

| Bone | Joint | Grid size | Grid covers (x, y, z) | What it holds |
| --- | --- | --- | --- | --- |
| hips | (0, 14, 0) | 18 x 9 x 14 | -9..9, 8..17, -7..7 | pelvis (shorts), a tunic's skirt, trouser waist |
| torso | (0, 15, 0) | 18 x 18 x 16 | -9..9, 10..28, -8..8 | chest, waist, shoulders' tops, belt, collar |
| head | (0, 26, 0) | 27 x 29 x 24 | -13.5..13.5, 23..52, -12..12 | neck, skull, ears, hair, face, hats |
| armR / armL | (-9 / 9, 25, 0) | 8 x 14 x 8 | joint +-4, 14..28, -4..4 | upper arm and forearm, sleeves, pauldrons |
| handR / handL | (-9 / 9, 16, 0) | 8 x 8 x 8 | joint +-4, 10..18, -4..4 | the fist, gloves |
| legR / legL | (-3 / 3, 14, 0) | 10 x 17 x 13 | joint +-5, 0..17, -5..8 | thigh, shin, foot, trousers, boots |

Grid-to-model: `model = grid - GRIDS[bone].origin + joint` (a voxel's centre is `(gx + .5, ...)`); `boneFrame(bone)` does it.
Parents: hips > torso > head, armR, armL > handR, handL; hips > legR, legL. The rig rotates each part about its joint.

## Anatomy (model space)

**Head** (grid: `gx = x + 13.5`, `gy = y - 23`, `gz = z + 12`)
- Skull: a rounded box, x -9.5..9.5 (19 wide), y 26..44 (18 tall), z -8..9 (17 deep), corner radius 3.5, so the front is a
  flat plane 13 voxels wide: `skull` in `anatomy.js`. Centre (0, 35, 0.5). Chin y = 26, top y = 44 (the `crown` anchor).
- Neck: cylinder radius 2.7 at x = 0, z = 0.5, y 23..28 (in the head grid, so it turns with the head).
- Ears: ellipsoids at x = +-9.9, y = 34, z = 0, radii (1.7, 2.5, 1.9): they stick out about 2 voxels; the inner ear is a darker voxel.
- Face rows (model y) on the front plane (z = 9): brows y = 37, eyes y = 33..35 (2 wide x 3 tall), cheeks y = 31, nose y = 31
  (one voxel proud, z = 10), mouth y = 28; columns: eyes at x = 3, 4 (left) and -4, -3 (right), brows x = 2..4 / -4..-2.
  Ben's goatee: moustache y = 29, tuft y = 26..27. Cleo's glasses: rings x = 1..6 / -6..-1, y = 32..36, one voxel proud,
  a bridge at x = 0, y = 35, arms back along y = 35.
- Hair: a 2-voxel shell over the skull (HAIR_BOX, x -11.5..11.5, y 25..46, z -10..11, minus the skull), above a blocky
  **hairline** (fringe y 38-40, sides y 31-36, back y 29-32). The two parts the rig composes are **disjoint**, and together
  they are the whole style:
  - `hair`: the low hair, y < 37 (`HAT_LINE`): sideburns, the back, the nape. Always painted unless `hides.hair = 'all'`.
  - `hairTop`: the crown: every hair voxel at y >= 37 (top, fringe) **plus every spike voxel, wherever it sits**. Painted
    unless an item hides hair (`'top'` or `'all'`). So a cap with `hides: { hair: 'top' }` shows only the low hair under
    its brim and nothing pokes through. A `'top'` hat should cover the skull above y = 37 (`grow(skull, 1..2)` there).
  - Per style: Ben's crown is the fringe teeth, the top and ten stacked-block spikes (up to y ~ 56); his low hair is the
    sideburns and the back. Cleo's crown is the swept fringe, the top and the quiff (3 small spikes); his low hair is the
    mop at the sides and back down to y ~ 30, which covers his ears. Ada's crown is the even bowl fringe, the top and one
    cowlick; his low hair ends at the ears (they show).
  - Spikes are stacks of square cross-sections that taper to a single voxel: do the same for horns or crests.
- **Appearance** (`src/game/appearance.js`): hair, facial hair, eyewear, eyes, brows, extras and skin are parametric, drawn in
  `looks/` (one module per feature) behind `identityGrids(appearanceOrPlayerId)` and `baseGrids(appearance?)`. The three
  players are just the default appearances (`ben` spiky + goatee, `cleo` mop + round glasses, `ada` bowl cut). Ben is voxel for
  voxel the art he always had; Cleo's mop and Ada's bowl were redrawn by looks-polish (same people, a shaggier mop and a smoother dome). See "Appearance art" below for what each option looks like and how it behaves under items.
- A hat: paint `grow(skull, 1..2)` above y = 37 in the head grid (a cap), or an `attached` model on the `crown` anchor.
  A helm: `grow(skull, 2)` down to about y = 30, with `hides: { hair: 'all', face: true }`.

**Torso** (grid `gx = x + 9`, `gy = y - 10`, `gz = z + 8`)
- Shape: x -6..6 at the waist (y 15) widening to -7..7 from y = 20; y 13..25; z -4..5 (9 deep), corner radius 2.
  Chest front plane z = 5, back plane z = -4; shoulders' top y = 25; waist line y = 15 (the torso joint). The base shows
  the undershirt above y = 15 (hem row y = 15), the shorts below it, and a collar ring round the neck at y = 24.
- A tunic is a loose box (`tunicBody` in `rags.js`: x -8..8, y 11..26, z -5..6, chamfered) with blocky hem teeth, flat sides
  and a neck hole (`sub(shape, grow(neck, 0.9))`). It is the example of "cheap": flat planes and few steps. Patches and trims
  stand 1 voxel proud (front z = 6, back z = -5).
- Belts go at y = 14..15 as a slab `grow(torso, 3)` (solid; its inside is hidden), so they hug a bare body and stand 1-2
  voxels proud of a tunic or armour (items are at most 2 thick).

## Triangle budget (read before you draw)

A character is meshed once per bone with the engine's greedy meshing, ambient occlusion and the outline hull (the hull is
about 60% on top of the visible triangles). Budget: **about 8k triangles per character, hull included**. The bare body is
3.8k-5.7k (the hair is the difference), in rags with the stick 6.0k-7.9k. What costs: curved or ragged surfaces (every single-voxel step
splits quads, and AO breaks merges), 1-voxel noise, many colours on one plane. What is cheap: flat planes, boxes with a
small chamfer, bands, teeth 3 voxels wide, features as clean blocks. Measure with `/pages/voxel.html?player=ben&t=0.1`
(the `tris` line includes a ~50-triangle ground; compare with `&bare=1`).

**Arms** (arm grid `gx = x - jointX + 4`, `gy = y - 14`, `gz = z + 4`)
- 4 x 4 voxels: x 7..11 on the left (-11..-7 on the right), z -2..2, y 15..26 with a rounded shoulder cap (top y = 26, the
  shoulder joint is y = 25). The elbow is not a joint: the arm is one rigid piece. The undershirt's sleeve ends at y = 21.
- Hand: a 4 x 4 x 4 fist, y 12..16, below the wrist joint (y = 16), with a thumb voxel on the inner front.
  `ANCHORS.gripR` / `gripL`: the middle of the fist, 2 below the wrist joint, (-9 / 9, 14, 0).

**Hips and legs**
- Pelvis: x -6.6..6.6, y 11..16, z -4..5. Shorts end at y = 9 on the legs.
- Leg: 6 x 6 voxels, x 0..6 on the left (-6..0 on the right: they touch at the middle), z -3..3, y 2..15, rounded; the hip
  joint is y = 14. Foot: y 0..3, z -3..6 (9 long, the toes point +z). A boot is `grow(foot(s), 1)` clipped at y >= 0.
  The calf's skin shows from y 3 to the shorts' hem at y = 9.

## Anchors (`skeleton.js`, JOINT-RELATIVE: voxels from the bone's joint, not grid coordinates)

| Anchor | Bone | At | Use |
| --- | --- | --- | --- |
| gripR, gripL | handR, handL | (0, -2, 0), axis +y | the fist's middle; a held item's `grip` voxel point goes here, its +y along the axis |
| back | torso | (0, 8, -4) | between the shoulder blades, on the back plane (capes, wings, quivers) |
| crown | head | (0, 18, 0) | the top of the bare skull (tall hats, crowns); hair sits 1-2 voxels above it |

A held item whose foot should reach the ground when idle (a staff) puts its grip at 14 voxels above its foot: the fist is
14 above the ground. See `items/rag-stick.js`.

## Dev harness

`/src/voxel/body/preview.html?player=all&rags=1&dist=4&focus=24&az=0.7`: the base body, identity and the rag items
(or none: `rags=0`), independent of the rig. `hat=1` hides hairTop, `nohair=1`, `noface=1`, `blink=1` (eyes shut: `identityGrids().blink`), `pose=walk|swing|twist` rotates
limbs to check joints, `scheme=light`, `pol`, `dist`, `focus=head|body|<y>`.

## Appearance art (`looks/`)

`identityGrids(who)` takes an appearance object (validated; missing fields from Ben's look) or a player id and returns
`{ hair, hairTop, face, blink }`, each `{ head: Grid3 }`. `baseGrids(appearance?)` takes the same (its `skin`; default `s3`, the
original `'skin'` ramp; every other tone is a `'#hex'` voxel with neck, inner ear, nose, cheeks and mouth derived from it,
`looks/tones.js`). Hair materials are the pixel engine's ramp for ginger, ink and blond (Ben, Cleo, Ada keep their hand-tuned
shading) and `'#hex'` for the other palette colours; brows are the hair's darkest shade, facial hair the hair material.

**The hat line (`HAT_LINE` = model y 37).** Every hairstyle is split in two disjoint grids:
- `hair`: the low hair, y < 37: sideburns, back, nape, long hair's curtains, the lower part of a ponytail. Painted unless an item has `hides.hair = 'all'`.
- `hairTop`: the crown, y >= 37, plus every spike voxel, a bun and a mohawk's crest, wherever they sit. Painted unless an item hides hair
  (`'top'` or `'all'`). A hat with `hides: { hair: 'top' }` should cover the skull above y = 37; what remains below it (sideburns, nape,
  long hair behind the head, the ponytail's tail) is always attached to the skull (a test checks `hair` alone and `hair + hairTop`).
- Long, wavy and ponytail hair hang BEHIND the head, down to the shoulder line (y = 23 for long hair and the ponytail, 25 for wavy; the side curtains stop at y = 26, where a cape is anchored
  at z = -4). They are part of the head bone, so they turn with the head and never fight a tunic or a cape; they stay clear of the shoulders
  (arm grids reach y = 26 at |x| >= 7).
- A face-hiding item (`hides.face`) hides everything in `face`: eyes, brows, extras (freckles, blush, beauty mark, scars, earrings), facial hair and eyewear.
  Eyewear and beards stand 1-2 voxels proud of the skull (frames at skull + 1, a full beard's chin at + 2), so a helm that is `grow(skull, 2)` covers them.
- Goggles have a strap round the head at y = 36..37, flush with the hair (it replaces the voxels there, up to skull + 2).

| Feature | Options (ids) | Drawn in |
| --- | --- | --- |
| hair | spiky, mop, bowl, buzz, side-part, long, ponytail, curly, bun, mohawk, wavy, bald (outlines below) | `looks/hair.js` |
| eyes | round (2 x 3, the original), almond, wide, narrow, sleepy, happy (a closed arch) | `looks/eyes.js` (`blink` shuts every shape; the happy eye is already closed) |
| brows | straight, arched, thick, thin, angled, bushy | `looks/eyes.js` |
| facial | none, stubble, goatee, moustache, short-beard, full-beard, chin-strap, handlebar | `looks/facial.js` |
| eyewear | none, round, square, rectangle, aviator, sunglasses, goggles, monocle | `looks/eyewear.js` |
| extras | freckles, blush, beauty-mark, scar-cheek, scar-brow, earring-left, earring-right | `looks/extras.js` |

**Hairstyle silhouettes (each has its own, from the front, the side and the back; `test/voxel-appearance.test.js` checks every pair).**
Add a style by giving it its own outline first, then paint; never reuse the shell `HAIR_BOX` with only a different hairline: that is what made five styles read as one cap.

| Style | Outline | Colour |
| --- | --- | --- |
| spiky | a ring of ten stacked spikes round the crown, one tall (Ben, unchanged) | base |
| mop | three voxels of volume, a heavy slanted fringe to his left, ragged hems on the sides and the back (to the jaw), a quiff | slanted strands in the mid shade all over |
| bowl | a smooth dome (two and a half voxels), one straight fringe line, one flat edge all round at the ears, one cowlick | plain |
| buzz | one voxel on the skull: a widow's-peak front line, short temples, a bare nape | the base on top, the mid shade fading toward the hairline |
| side-part | tight sides, a high swept wave on his left that juts forward over the brow, a dark part line | slanted strands on the wave |
| long | curtains past the ears and a long back curtain, down to the shoulder line (y 26 at the sides, 23 at the back), a centre-parted fringe | vertical strands |
| ponytail | sleek and swept back, the nape bare, a thick (7 wide, 4 deep) tail from a tie, hanging to y 23 | the tie in the contrasting shade (`edge`), a highlight stripe down the tail |
| curly | a big round puff (a superellipsoid: a sphere's terraces turn into bullseyes), no lumps | rows of short mid-shade dashes |
| bun | a sleek scalp and a big round bun (r 5) high on the crown with a tie band | the band in the `edge` shade |
| mohawk | a tall 5-wide crest narrowing to 3, up to y 51, over shaved sides | the stubble on the sides in the mid shade |
| wavy | shoulder length, a triangle-wave zigzag outline (clean diagonals, period 8) widening to a flick at the hem | zigzag strands following the wave |

`hairShades` (`looks/tones.js`) gives every style `hi`, `base`, `mid`, `dark` and `edge` (the shade that stands out from the hair: dark on light hair, the highlight on dark hair). Curved surfaces cost triangles: curly is the
heaviest after spiky, so check `node --test test/voxel-appearance.test.js` (every hair <= 1.15 x Ben's) before adding volume.

**Faces on every skin tone** (`looks/tones.js`). The default tone (s3) keeps the original colours. Every tone: the iris is pushed away from the skin when its luma is within 0.12 of it
(`irisLift`); the dark tones (s8-s10) also get near-black lashes, a lighter lower lid under each eye (`rim`, in `face` and `blink` alike) and lips lighter than the skin
(`mouth`, `mouthD`), because a dark line vanishes in a dark face. `test/voxel-appearance.test.js` checks the contrast of the iris, mouth and lashes on all ten.

Budget: the heaviest hair (spiky, curly) adds about 2.1k triangles to the head, a full beard 0.3k, goggles 0.3k, all extras 0.14k (hull not
counted); the test `voxel-appearance` fails above 3000 for the heaviest combination (curly + full beard + goggles + every extra).

**Dev harnesses** (all take any appearance field as a parameter, e.g. `&hair=long&hairColor=brown&facial=full-beard&skin=s7&extras=freckles,blush`):
- `/src/voxel/body/looks/sheet.html?set=hair|facial|eyewear|eyes|brows|extras|skins|skin|colors|eyecolors|eyewearcolors|players|heavy&views=0.7,2.5&cell=200&cols=6`
  contact sheets (`closeup=1` crops to the face, `only=a,b`, `blink=1`, `hat=1`, `scheme=light`; `set=skins` is the ten tones, `set=skin` hair colour x skin tone;
  `base=<json>` picks the look the set varies; `nolabel=1&cell=44` is game distance, about one screen pixel per voxel: zoom the screenshot 4x to read it).
- `/src/voxel/body/looks/gear.html?lineup=hair&equip=gravelight-hood,demo-cape&clip=attack&k=0.4&az=2.6`: the real rig with the appearance and gear
  (`equip=test-top-cap` hides only the crown, `test-visor` hides the face), one character per option with `lineup=<field>`.
- `/src/voxel/body/preview.html?lineup=hair&rags=1&dist=12&focus=26`: the body harness above with the same appearance parameters and `lineup`.
