// Procedural clips on bones: pure functions of time, no three.js, so they run (and are tested) in node.
//   evalClip(clip, t, { reduced, player, clock, speed, seat, phase, mannequin }) -> Pose
//   Pose = { bones: { [bone]: [rx, ry, rz, px, py, pz] }, blink: boolean, flash: 0..1, energy: 0..1, k: 0..1, done: boolean }
// Rotations are radians, offsets are voxels, both FROM REST. Idle is always underneath (breathing, sway, blinks); a
// one-shot adds to it and ends at rest, so returning to idle never pops. 'defeated' ends in a held slump.
//
// Conventions (three.js, +z forward, +y up, the character's left is +x):
//   rx > 0 tips the top of a part forward (a hanging arm swings BACK); rx < 0 leans back (a hanging arm swings forward)
//   rz > 0 swings a hanging part toward +x (the left arm out; the right arm in); ry > 0 turns to the character's left
// Feel: pose-to-pose with strong anticipation and overshoot, short holds on impact ("hit stop"), no smoothing of the
// poses themselves, so chunky blocks read as weight rather than as rubber. Reduced motion: idle is still; one-shots
// become a short, small pose change (defeated just lands in its slump).
//
// Clip kinds (player homes added walk and sit, docs/ranked-game-home.md):
//   loops    idle, stance, walk   never end. stance is the combat idle (docs/ranked-game.md "Combat stage"): knees bent, a lean
//                            into the fight, the weapon arm up and the guard arm forward, the weight shifting from foot to foot;
//                            one-shots take base: 'stance' to ride on it instead of on idle and return to it without a pop.
//                            walk walk runs on a PHASE (cycles, 0..1 = one full gait of two steps) that the
//                            character accumulates at walkCadence(speed), so a controller can change speed mid-walk
//                            without the feet jumping. speed = ground speed in world units per second.
//   one-shots attack, hit, cheer   end at rest (idle underneath), the character returns to idle by itself
//   holds    defeated, sit   play a transition, then keep the last pose until another clip starts. sit takes
//                            seat = the height of the seat surface above the floor, in voxels (default 14): the hips go
//                            there, the legs stretch forward (the body has no knees). The ROOT stays where the
//                            controller put it (on the seat's x / z, at the floor's height).
// Mannequin (armor stands): 'idle' is a still display pose (no sway, no blink), and the other clips ride on it.
import { CLIPS } from '../contract.js';

export const ONE_SHOT = Object.freeze({ attack: 0.95, hit: 0.6, cheer: 1.8, defeated: 1.4 }); // seconds
export const SIT_SECONDS = 0.7;  // sitting down (then it holds)
export const SECONDS = Object.freeze({ ...ONE_SHOT, sit: SIT_SECONDS });
export const LOOPS = Object.freeze(['idle', 'stance', 'walk']);
export const HOLDS = Object.freeze(['defeated', 'sit']);
export const isLoop = (clip) => LOOPS.includes(clip);
export const isHold = (clip) => HOLDS.includes(clip);
export const DEFAULT_WALK_SPEED = 1.6;  // world units per second (about the cadence the clip was tuned at)
export const DEFAULT_SEAT = 14;         // voxels
// gait cycles per second for a ground speed, so the planted foot does not slide: one cycle is two steps, and a step
// carries the foot back by 2 * 14 * sin(A) voxels (14 = hip to sole, A = the leg swing, see walkBones). Clamped: very
// slow is a shuffle, very fast stays a walk.
export const walkCadence = (speed = DEFAULT_WALK_SPEED) => {
  const v = Number.isFinite(speed) ? speed : DEFAULT_WALK_SPEED;
  return Math.min(3.2, Math.max(0.4, v / Math.max(0.05, 1.75 * Math.sin(0.55 * walkAmp(v)))));
};
export const REDUCED_SECONDS = 0.4;
export const DURATION = SECONDS;

const TAU = Math.PI * 2;
const E = {
  lin: (u) => u,
  in: (u) => u * u * u,
  out: (u) => 1 - (1 - u) ** 3,
  snap: (u) => 1 - (1 - u) ** 5,
  inOut: (u) => u * u * (3 - 2 * u),
  back: (u) => { const c = 1.9; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; }, // overshoots, settles
  hold: (u) => (u < 1 ? 0 : 1),
};
export const EASE = E;

const z6 = () => [0, 0, 0, 0, 0, 0];
const six = (a) => { const o = z6(); for (let i = 0; i < a.length; i++) o[i] = a[i]; return o; };
const key = (k, ease, bones, extra) => ({ k, ease, bones: Object.fromEntries(Object.entries(bones).map(([n, a]) => [n, six(a)])), ...extra });

function sampleKeys(keys, k) {
  if (k <= keys[0].k) return { bones: keys[0].bones, flash: keys[0].flash ?? 0 };
  let i = 0;
  while (i < keys.length - 2 && k > keys[i + 1].k) i++;
  const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)];
  const u = b.k === a.k ? 1 : Math.min(1, Math.max(0, (k - a.k) / (b.k - a.k))), e = E[b.ease ?? 'inOut'](u);
  const bones = {};
  for (const n of new Set([...Object.keys(a.bones), ...Object.keys(b.bones)])) {
    const p = a.bones[n] ?? z6(), q = b.bones[n] ?? z6();
    bones[n] = p.map((v, j) => v + (q[j] - v) * e);
  }
  return { bones, flash: (a.flash ?? 0) + ((b.flash ?? 0) - (a.flash ?? 0)) * e };
}

// ---- the poses (tuned in the viewer: /pages/voxel.html?player=all&clip=attack&t=...&k=...) ----
// Wrist (handR / handL) rotations counter the arm so a held item keeps pointing where the story needs it.
const ATTACK = [
  key(0, 'lin', {}),
  key(0.30, 'inOut', { // wind-up: weight back, right arm cocked up and behind, tip back
    hips: [0, 0, 0, 0, -2, -1], torso: [-0.2, 0.55, 0], head: [-0.12, 0.15, 0],
    armR: [2.55, 0, -0.25], handR: [-3.1, 0, 0], armL: [-0.7, 0, 0.45], legR: [0.2, 0, 0], legL: [-0.28, 0, 0],
  }),
  key(0.40, 'inOut', { // anticipation: a held breath, a tiny shake
    hips: [0, 0, 0, 0, -2.5, -1], torso: [-0.26, 0.62, 0], head: [-0.16, 0.2, 0],
    armR: [2.7, 0, -0.3], handR: [-3.2, 0, 0], armL: [-0.8, 0, 0.5], legR: [0.22, 0, 0], legL: [-0.3, 0, 0],
  }),
  key(0.54, 'snap', { // strike: lunge forward, arm swung through, tip forward and down
    root: [0, 0, 0, 0, 0, 4], hips: [0, 0, 0, 0, -3, 1], torso: [0.26, -0.6, 0], head: [0.02, -0.25, 0],
    armR: [-1.5, 0, -0.1], handR: [3.4, 0, 0], armL: [0.7, 0, 0.9], legR: [-0.7, 0, 0], legL: [0.6, 0, 0],
  }),
  key(0.64, 'out', { // hit stop: the blow lands and holds a beat
    root: [0, 0, 0, 0, 0, 4.5], hips: [0, 0, 0, 0, -3, 1], torso: [0.3, -0.62, 0], head: [0.04, -0.27, 0],
    armR: [-1.62, 0, -0.1], handR: [3.6, 0, 0], armL: [0.75, 0, 0.95], legR: [-0.72, 0, 0], legL: [0.62, 0, 0],
  }),
  key(0.82, 'inOut', { root: [0, 0, 0, 0, 0, 1.5], hips: [0, 0, 0, 0, -1, 0], torso: [0.15, -0.2, 0], armR: [-0.6, 0, -0.05], handR: [1.0, 0, 0], armL: [0.2, 0, 0.3], legR: [-0.25, 0, 0], legL: [0.2, 0, 0] }),
  key(1, 'out', {}),
];
const HIT = [
  key(0, 'lin', {}),
  key(0.12, 'snap', { // the blow: thrown back, head whipped, arms flung, white flash
    root: [0, 0, 0, 0, 0, -3], hips: [0, 0, 0, 0, -1, 0], torso: [-0.38, 0.1, 0], head: [-0.6, 0.15, 0],
    armR: [0.7, 0, -0.75], armL: [0.5, 0, 0.8], handR: [0.3, 0, 0], legR: [0.25, 0, 0], legL: [-0.1, 0, 0],
  }, { flash: 1 }),
  key(0.30, 'out', { root: [0, 0, 0, 0, 0, -2], torso: [-0.2, 0.05, 0], head: [-0.25, 0.08, 0], armR: [0.3, 0, -0.4], armL: [0.25, 0, 0.45], legR: [0.12, 0, 0] }),
  key(0.62, 'inOut', { root: [0, 0, 0, 0, 0, -0.6], torso: [-0.06, 0, 0], head: [-0.08, 0, 0] }),
  key(1, 'back', {}),
];
const CHEER = [
  key(0, 'lin', {}),
  key(0.10, 'inOut', { hips: [0, 0, 0, 0, -1.5, 0], torso: [0.18, 0, 0], head: [0.1, 0, 0], armR: [0.6, 0, -0.2], armL: [0.6, 0, 0.2] }), // crouch
  key(0.27, 'out', { // up, arms thrown wide and high
    root: [0, 0, 0, 0, 7, 0], torso: [-0.12, 0, 0], head: [-0.28, 0, 0],
    armR: [-0.1, 0, -2.46], handR: [0, 0, 2.46], armL: [-0.1, 0, 2.46], handL: [0, 0, -2.46], legR: [0, 0, -0.2], legL: [0, 0, 0.2],
  }),
  key(0.42, 'in', { root: [0, 0, 0, 0, 0, 0], hips: [0, 0, 0, 0, -1.5, 0], torso: [0.12, 0, 0], head: [-0.1, 0, 0], armR: [-0.1, 0, -2.20], handR: [0, 0, 2.20], armL: [-0.1, 0, 2.20], handL: [0, 0, -2.20] }), // land
  key(0.52, 'out', { hips: [0, 0, 0, 0, 0, 0], torso: [0, 0.15, 0], head: [-0.2, 0, 0], armR: [-0.1, 0, -2.38], handR: [0, 0, 2.38], armL: [-0.1, 0, 2.38], handL: [0, 0, -2.38] }),
  key(0.68, 'out', { root: [0, 0, 0, 0, 6, 0], torso: [-0.1, -0.2, 0], head: [-0.3, 0.1, 0], armR: [-0.3, 0, -2.55], handR: [0, 0, 2.55], armL: [-0.3, 0, 2.55], handL: [0, 0, -2.55], legR: [0.15, 0, -0.18], legL: [-0.15, 0, 0.18] }),
  key(0.82, 'in', { hips: [0, 0, 0, 0, -1.5, 0], torso: [0.12, 0, 0], armR: [-0.1, 0, -2.11], handR: [0, 0, 2.11], armL: [-0.1, 0, 2.11], handL: [0, 0, -2.11] }),
  key(0.92, 'inOut', { torso: [-0.05, 0, 0], armR: [-0.2, 0, -1.2], handR: [0, 0, 1.2], armL: [-0.2, 0, 1.2], handL: [0, 0, -1.2] }),
  key(1, 'out', {}),
];
// The slump: sits down on the ground, legs out in front, head hanging, arms limp. Held for good.
const SLUMP = {
  root: [0, 0, 0, 0, 0, 2], hips: [0, 0, 0, 0, -11, 0], torso: [0.26, 0.1, 0.07], head: [0.34, 0.2, -0.1],
  armR: [-0.7, 0, -0.3], armL: [-0.55, 0, 0.35], handR: [0.1, 0, 0], legR: [-1.5, 0, -0.18], legL: [-1.45, 0, 0.18],
};
const DEFEATED = [
  key(0, 'lin', {}),
  key(0.14, 'snap', { root: [0, 0, 0, 0, 0, -2.5], torso: [-0.35, 0, 0], head: [-0.5, 0, 0], armR: [0.6, 0, -0.7], armL: [0.5, 0, 0.7] }, { flash: 0.8 }), // struck
  key(0.40, 'inOut', { root: [0, 0, 0, 0, 0, -1], hips: [0, 0, 0, 0, -3, 0], torso: [0.15, 0, 0.1], head: [0.3, 0.1, 0], armR: [0.1, 0, -0.5], armL: [0.1, 0, 0.5], legR: [-0.2, 0, 0], legL: [-0.15, 0, 0] }), // knees go
  key(0.78, 'in', { ...SLUMP, hips: [0, 0, 0, 0, -11.5, 0], head: [0.3, 0.1, -0.05] }), // drops
  key(0.88, 'out', SLUMP),
  key(1, 'out', SLUMP),
];
const CLIP_KEYS = { attack: ATTACK, hit: HIT, cheer: CHEER, defeated: DEFEATED };
const PEAK = { attack: 0.64, hit: 0.12, cheer: 0.27, defeated: 1 }; // the pose reduced motion shows

// ---- sit: the transition keys depend on the seat height (the hips go to it), so they are built per seat ----
// Rest hips joint is at y = 14 and a sitting thigh is 6 thick, so the joint sits about 3.5 above the seat surface.
const hipsFor = (seat) => seat + 3.5 - 14;
const SIT_POSE = (dy) => ({
  hips: [0, 0, 0, 0, dy, 0], torso: [0.04, 0, 0], head: [-0.05, 0, 0],
  armR: [-0.95, 0, 0.12], armL: [-0.95, 0, -0.12], handR: [0.4, 0, 0], handL: [0.4, 0, 0], // hands rest on the thighs
  legR: [-1.5, 0, -0.1], legL: [-1.5, 0, 0.1],                                              // legs out in front, toes up
});
const sitMemo = new Map();
function sitKeys(seat) {
  const dy = hipsFor(seat), id = dy.toFixed(1);
  if (!sitMemo.has(id)) {
    const pose = SIT_POSE(dy);
    sitMemo.set(id, [
      key(0, 'lin', {}),
      key(0.26, 'inOut', { // a small crouch: the knees ask the seat for permission
        hips: [0, 0, 0, 0, -2.5, 0], torso: [0.2, 0, 0], head: [-0.1, 0, 0],
        armR: [0.35, 0, -0.2], armL: [0.35, 0, 0.2], legR: [-0.25, 0, -0.04], legL: [-0.25, 0, 0.04],
      }),
      key(0.44, 'out', { // a little hop up and back
        hips: [0, 0, 0, 0, Math.max(dy, 0) + 1.2, -0.8], torso: [-0.1, 0, 0], head: [-0.12, 0, 0],
        armR: [-0.3, 0, -0.35], armL: [-0.3, 0, 0.35], legR: [-1.2, 0, -0.08], legL: [-1.2, 0, 0.08],
      }),
      key(0.64, 'in', { ...pose, hips: [0, 0, 0, 0, dy - 0.7, 0], torso: [0.12, 0, 0], head: [-0.02, 0, 0] }), // lands, a little squashed
      key(1, 'back', pose),
    ]);
  }
  return sitMemo.get(id);
}
export const sitHipsY = hipsFor;

// ---- walk: a cheerful chibi walk. One cycle (phase 0..1) is two steps; the legs are rigid (no knees), so the
// hips drop as the legs spread (the planted foot stays on the floor) and a small hop adds the bounce. ----
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const walkAmp = (speed) => clamp01(speed / 0.35) * (0.8 + 0.2 * Math.min(1.5, Math.max(0, speed) / DEFAULT_WALK_SPEED));
function walkBones(phase, speed, reduced) {
  const a = walkAmp(Number.isFinite(speed) ? speed : DEFAULT_WALK_SPEED), th = phase * TAU, s = Math.sin(th), c = Math.cos(th);
  if (reduced) { // minimal: the legs and arms trade places a little, nothing bounces or twists
    const f = 0.28 * a * s;
    return {
      legR: six([-f]), legL: six([f]), armR: six([-0.1 + f * 0.8, 0, -0.07]), armL: six([-0.1 - f * 0.8, 0, 0.07]),
    };
  }
  const A = 0.55 * a, f = A * s;                 // right leg forward angle; the left is the opposite
  const drop = 14 * (1 - Math.cos(f)), hop = 0.9 * a * c * c; // planted foot stays down; bounce at passing
  const swing = 0.8 * a * s;                     // arms: the right arm goes back as the right leg goes forward
  return {
    hips: six([0, 0.08 * a * s, 0.03 * a * c, 0.35 * a * c, hop - drop, 0]),
    torso: six([0.06 * a + 0.02 * a * Math.cos(2 * th), -0.2 * a * s, -0.04 * a * c, 0, 0, 0]),
    head: six([-0.05 * a + 0.035 * a * Math.cos(2 * th - 0.9), 0.12 * a * s, 0.03 * a * c]),
    legR: six([-f, 0, 0, 0, 1.5 * a * Math.max(0, c), 0]),
    legL: six([f, 0, 0, 0, 1.5 * a * Math.max(0, -c), 0]),
    armR: six([swing, 0, -0.14 - 0.03 * a, 0, 0, 0]), armL: six([-swing, 0, 0.14 + 0.03 * a, 0, 0, 0]),
    handR: six([0.14 - swing * 0.5, 0, 0]), handL: six([swing * 0.5, 0, 0]),
  };
}

// ---- mannequin: a still pose for an armor stand (arms a little out, legs a little apart, a slight turn of the head) ----
const DISPLAY = {
  head: six([0, 0.1, 0]), armR: six([-0.22, 0, -0.2]), armL: six([-0.12, 0, 0.22]), handR: six([0.26, 0, 0]),
  legR: six([0, 0, -0.06]), legL: six([0, 0, 0.06]),
};
export const DISPLAY_POSE = DISPLAY;

// ---- stance: the combat idle ----
// Weapon arm raised in front, guard arm forward, knees bent (the hips drop a little, the legs split front and back), a lean into the
// fight and the head turned back a touch towards the viewer (the scene turns the body towards the boss, so the face stays readable).
// Weight shifts slowly from foot to foot; the weapon hand tips now and then.
const STANCE = {
  hips: [0, -0.1, 0, 0, -1.2, 0.8], torso: [0.3, 0.2, 0], head: [-0.28, -0.3, 0],
  armR: [-1.5, 0, -0.3], handR: [2.0, 0, 0], armL: [-1.1, 0, 0.55], handL: [0.4, 0, 0],
  legR: [-0.3, 0, -0.3], legL: [0.25, 0, 0.3],
};
function stanceBones(t, ph, still) {
  const bones = {};
  add(bones, Object.fromEntries(Object.entries(STANCE).map(([n, a]) => [n, six(a)])));
  if (still) return bones;
  const w = Math.sin((t + ph * 0.3) * TAU / 2.8), b = Math.sin((t + ph * 0.37) * TAU / 1.9), h = Math.sin((t + ph) * TAU / 4.3);
  add(bones, {
    hips: six([0, 0.03 * w, 0.015 * w, 0.55 * w, 0.18 * b - 0.12 * Math.abs(w), 0]),
    torso: six([0.02 * b, -0.04 * w, -0.025 * w, 0, 0.25 * b, 0]),
    head: six([-0.015 * b, 0.06 * h, 0.02 * h]),
    armR: six([0.05 * b + 0.04 * w, 0, 0.02 * w]), handR: six([0.07 * Math.sin((t + ph) * TAU / 3.1)]),
    armL: six([-0.04 * b, 0, -0.03 * w]),
    legR: six([0.05 * w, 0, 0]), legL: six([-0.05 * w, 0, 0]),
  });
  return bones;
}

// ---- idle ----
const phase_ = (player) => [...String(player ?? '')].reduce((a, c) => a + c.charCodeAt(0), 0) % 7;
function idleBones(t, ph) {
  const b = Math.sin((t + ph * 0.37) * TAU / 3.4), s = Math.sin((t + ph * 0.5) * TAU / 6.8), h = Math.sin((t + ph) * TAU / 5.3);
  return {
    hips: six([0, 0, s * 0.012, s * 0.3, 0, 0]),
    torso: six([b * 0.012, s * 0.02, -s * 0.012, 0, b * 0.45, 0]),
    head: six([-b * 0.015 + Math.sin((t + ph) * TAU / 4.1) * 0.025, h * 0.1, h * 0.025]),
    armR: six([-0.12 + b * 0.025, 0, -0.07 - b * 0.03]), armL: six([-0.06 - b * 0.025, 0, 0.07 + b * 0.03]),
    handR: six([0.14, 0, 0]),
  };
}
const blinkAt = (t, ph) => { const period = 3.6 + (ph % 3) * 0.55, u = (t + ph * 0.9) % period; return u < 0.13; };

const add = (into, from, gain = 1) => { for (const [n, a] of Object.entries(from)) { const o = into[n] ?? (into[n] = z6()); for (let i = 0; i < 6; i++) o[i] += a[i] * gain; } };
const scaled = (bones, g, noRootMove) => Object.fromEntries(Object.entries(bones).map(([n, a]) => [n, a.map((v, i) => (noRootMove && n === 'root' && i >= 3 ? 0 : v * g))]));

// t: seconds since the clip started; clock: seconds since the character began (idle runs on it, so it never restarts)
// speed / phase: walk (ground speed in units per second; gait cycles, default t * walkCadence(speed)); seat: sit (voxels)
// base: 'idle' | 'stance', the loop a one-shot rides on and returns to.
export function evalClip(clip, t, { reduced = false, player = '', clock = t, speed = DEFAULT_WALK_SPEED, seat = DEFAULT_SEAT, phase, mannequin = false, base = 'idle' } = {}) {
  if (!CLIPS.includes(clip)) throw new Error('voxel clip: unknown clip "' + clip + '"');
  const ph = phase_(player), bones = {};
  if (clip === 'idle') {
    if (mannequin || reduced) { add(bones, mannequin ? DISPLAY : {}); return { bones, blink: false, flash: 0, energy: 0, k: 0, done: false }; }
    add(bones, idleBones(clock, ph));
    return { bones, blink: blinkAt(clock, ph), flash: 0, energy: 0.1, k: 0, done: false };
  }
  const stance = base === 'stance' && !mannequin;
  if (clip === 'stance') {
    if (mannequin) { add(bones, DISPLAY); return { bones, blink: false, flash: 0, energy: 0, k: 0, done: false }; }
    add(bones, stanceBones(clock, ph, reduced));
    return { bones, blink: reduced ? false : blinkAt(clock, ph), flash: 0, energy: reduced ? 0 : 0.2, k: 0, done: false };
  }
  if (clip === 'walk') {
    const cycles = phase ?? t * walkCadence(speed);
    if (!reduced && !mannequin) add(bones, { head: idleBones(clock, ph).head }); // the nods of idle go on under the walk
    add(bones, walkBones(cycles, speed, reduced));
    return { bones, blink: reduced ? false : blinkAt(clock, ph), flash: 0, energy: reduced ? 0 : 0.35 * walkAmp(speed), k: 0, done: false };
  }
  const dur = reduced ? REDUCED_SECONDS : SECONDS[clip], k = Math.min(1, Math.max(0, t / dur)), done = t >= dur;
  const keys = clip === 'sit' ? sitKeys(seat) : CLIP_KEYS[clip];
  if (reduced) {
    add(bones, mannequin ? DISPLAY : stance ? stanceBones(clock, ph, true) : {});
    if (clip === 'sit') { add(bones, scaled(sampleKeys(keys, 1).bones, E.out(k), true)); return { bones, blink: false, flash: 0, energy: 0, k, done }; }
    const peak = sampleKeys(keys, PEAK[clip]);
    const w = clip === 'defeated' ? E.out(k) : Math.sin(Math.PI * k) * 0.55;
    add(bones, scaled(peak.bones, w, true));
    return { bones, blink: false, flash: clip === 'hit' || clip === 'defeated' ? Math.max(0, 1 - k * 3) * 0.6 : 0, energy: 0, k, done };
  }
  // the layer under the clip (idle's breathing, or the display pose on a mannequin), fading as the clip takes over
  const idleGain = clip === 'sit' ? 1 - 0.5 * E.inOut(Math.min(1, k * 2)) : clip === 'defeated' ? 1 - E.out(Math.min(1, k * 1.5)) * 0.65 : { attack: 0.25, hit: 0, cheer: 0.15 }[clip] ?? 0;
  if (stance) { // the stance underneath: it steps back as the clip takes over and comes back as it ends, so the return is seamless
    const g = clip === 'attack' || clip === 'hit' ? 0.25 + 0.75 * (1 - E.inOut(Math.min(1, k / 0.18)) + E.inOut(Math.max(0, (k - 0.8) / 0.2))) : clip === 'cheer' ? 0.15 + 0.85 * (1 - E.inOut(Math.min(1, k / 0.1)) + E.inOut(Math.max(0, (k - 0.85) / 0.15))) : 0;
    add(bones, stanceBones(clock, ph, false), Math.min(1, g));
  } else add(bones, mannequin ? DISPLAY : idleBones(clock, ph), idleGain);
  const s = sampleKeys(keys, k);
  add(bones, s.bones);
  const energy = clip === 'defeated' ? Math.max(0, 1 - k * 2) : clip === 'sit' ? Math.sin(Math.PI * Math.min(1, k * 1.4)) * 0.6 : Math.sin(Math.PI * k);
  return { bones, blink: clip === 'cheer' ? blinkAt(clock, ph) : clip === 'sit' && k > 0.8 ? blinkAt(clock, ph) : false, flash: s.flash, energy, k, done };
}

// Blend two poses (a transition between clips): u = 0 -> a, 1 -> b.
export function blendPoses(a, b, u) {
  const bones = {};
  for (const n of new Set([...Object.keys(a.bones), ...Object.keys(b.bones)])) {
    const p = a.bones[n] ?? z6(), q = b.bones[n] ?? z6();
    bones[n] = p.map((v, i) => v + (q[i] - v) * u);
  }
  return { ...b, bones, flash: a.flash + (b.flash - a.flash) * u };
}
export const clipSeconds = (clip, reduced = false) => (isLoop(clip) ? Infinity : reduced ? REDUCED_SECONDS : SECONDS[clip]);
