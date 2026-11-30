// Pure scene logic (no three.js, no DOM), so node tests can cover it.
// The eight wardrobe view directions, clockwise from the front. 'S' = the character faces the viewer, 'E' = faces the viewer's right,
// 'N' = faces away; 'SE', 'NE', ... are the 3/4 views in between.
export const DIRECTIONS = Object.freeze(['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW']);

// A quarter turn of a character's yaw, eight to a full turn (the wardrobe's directions).
const OCTANT = Math.PI / 4;

// Everything but the aura is drawn on the body; the key changes exactly when the model has to be re-dressed.
export function loadoutKey(loadout = {}) {
  return Object.keys(loadout).filter((s) => s !== 'aura').sort().map((s) => s + '=' + (loadout[s] ?? '')).join('|');
}

// place 1..3 -> stage.players[place - 1]. Players without a (valid, unique) place fill the free spots in order.
export function assignSpots(players, spots) {
  const out = new Map(), used = new Set();
  for (const p of players) {
    const i = Number.isInteger(p.place) ? p.place - 1 : -1;
    if (i >= 0 && i < spots.length && !used.has(i)) { used.add(i); out.set(p.id, spots[i]); }
  }
  let next = 0;
  for (const p of players) {
    if (out.has(p.id)) continue;
    while (used.has(next) && next < spots.length) next++;
    used.add(next);
    out.set(p.id, spots[Math.min(next, spots.length - 1)]);
  }
  return out;
}

// Default camera angles of a stage: `polar` (from straight up) falls back to DEFAULT_POLAR; azimuth 0 = camera on
// +z. Both are clamped into the stage's limits so a reset can never land outside what the controls allow.
export const DEFAULT_POLAR = Math.PI / 2 - 0.35;
export function defaultAngles(c) {
  const polar = clamp(Number.isFinite(c.polar) ? c.polar : DEFAULT_POLAR, c.minPolar ?? 0.05, c.maxPolar ?? Math.PI - 0.05);
  const azimuth = clamp(0, c.minAzimuth ?? -Infinity, c.maxAzimuth ?? Infinity);
  return { polar, azimuth };
}

export const easeInOut = (p) => (p <= 0 ? 0 : p >= 1 ? 1 : p * p * (3 - 2 * p));
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Which camera-facing HP fill to show: clamps and rounds to whole percent so the bar does not jitter.
export const hpFill = (hp) => Math.round(clamp(Number.isFinite(hp) ? hp : 1, 0, 1) * 100) / 100;

// ---------- framing: fit the stage into the free rectangle between the HUD panels ----------
// "u" space: a point seen by the camera, as x / (-z) / tan(fov / 2) and y / (-z) / tan(fov / 2): the vertical frame
// is -1..1 at every depth, x grows right, y up. fitFrame picks the pixel scale k (one u unit = k px) and the pixel
// position of the camera axis so the bounding box of the key points lands centred in the free rectangle.
export const ZERO_INSETS = Object.freeze({ left: 0, right: 0, top: 0, bottom: 0 });
export const cleanInsets = (i = {}) => {
  const n = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  return { left: n(i.left), right: n(i.right), top: n(i.top), bottom: n(i.bottom) };
};
// Free rectangle in canvas px: the canvas minus the insets minus a margin; padTop leaves room above heads for name tags.
export function freeRect(insets, W, H, { margin = 12, padTop = 0, padBottom = 0 } = {}) {
  const i = cleanInsets(insets);
  const x0 = i.left + margin, x1 = Math.max(x0 + 40, W - i.right - margin);
  const y0 = i.top + margin + padTop, y1 = Math.max(y0 + 40, H - i.bottom - margin - padBottom);
  return { x0, x1, y0, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}
export function uBox(points) {
  const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  for (const p of points) { b.x0 = Math.min(b.x0, p.x); b.x1 = Math.max(b.x1, p.x); b.y0 = Math.min(b.y0, p.y); b.y1 = Math.max(b.y1, p.y); }
  return b;
}
export function fitFrame(box, free, maxK = Infinity) {
  const bw = Math.max(1e-6, box.x1 - box.x0), bh = Math.max(1e-6, box.y1 - box.y0);
  const k = Math.min(free.w / bw, free.h / bh, maxK);
  const ucx = (box.x0 + box.x1) / 2, ucy = (box.y0 + box.y1) / 2;
  return { k, axisX: free.cx - ucx * k, axisY: free.cy + ucy * k };
}
// camera.setViewOffset arguments that put the camera axis at (axisX, axisY) with k px per u unit on a W x H canvas.
export function viewWindow({ k, axisX, axisY }, W, H) {
  const fullH = 2 * k, fullW = fullH * (W / H);
  return { fullW, fullH, offX: fullW / 2 - axisX, offY: fullH / 2 - axisY, w: W, h: H };
}
// Blend of two framings (f = 0 is a, f = 1 is b).
export const lerpFrame = (a, b, f) => ({ k: a.k + (b.k - a.k) * f, axisX: a.axisX + (b.axisX - a.axisX) * f, axisY: a.axisY + (b.axisY - a.axisY) * f });
// ---------- glides: critically damped springs ----------
// The camera and the framing never jump: each value follows a goal with a critically damped spring (no overshoot), so a goal that
// changes mid-glide (another player picked, the panel closed again) is followed smoothly from where the value is, with its speed
// kept. omega is the stiffness: the glide is within 2% of its goal after about 5.8 / omega seconds (0.8 s at 7.25).
export const GLIDE_OMEGA = 7.25;
export function springStep(x, v, goal, omega, dt) {
  const d = x - goal, e = Math.exp(-omega * dt), c = v + omega * d;
  return { x: goal + (d + c * dt) * e, v: (v - omega * c * dt) * e };
}
// A set of named numbers that glide to a goal. set(goal) retargets (partial goals keep the other values' goals), snap(goal?) jumps
// there, stop() freezes the values where they are, step(dt) moves them and says whether anything moved. eps: how close counts as arrived.
export function createSpring(initial, { omega = GLIDE_OMEGA, eps = {}, defaultEps = 2e-4 } = {}) {
  const keys = Object.keys(initial);
  let x = { ...initial }, g = { ...initial }, v = Object.fromEntries(keys.map((k) => [k, 0]));
  const near = (k) => Math.abs(x[k] - g[k]) <= (eps[k] ?? defaultEps) && Math.abs(v[k]) <= (eps[k] ?? defaultEps) * omega;
  const api = {
    get value() { return x; },
    get goal() { return g; },
    get settled() { return keys.every(near); },
    set(goal) { for (const k of keys) if (Number.isFinite(goal[k])) g[k] = goal[k]; },
    snap(goal) { if (goal) api.set(goal); for (const k of keys) { x[k] = g[k]; v[k] = 0; } },
    stop() { for (const k of keys) { g[k] = x[k]; v[k] = 0; } },
    step(dt) {
      if (api.settled) { if (keys.some((k) => x[k] !== g[k])) api.snap(); return false; }
      for (const k of keys) { const s = springStep(x[k], v[k], g[k], omega, dt); x[k] = s.x; v[k] = s.v; }
      if (api.settled) api.snap();
      return true;
    },
  };
  return api;
}

// Lighten a '#rrggbb' colour toward white by t (0..1).
export function lighten(hex, t) {
  const n = parseInt(hex.slice(1, 7), 16), mix = (c) => Math.round(c + (255 - c) * t).toString(16).padStart(2, '0');
  return '#' + mix((n >> 16) & 255) + mix((n >> 8) & 255) + mix(n & 255);
}


// ---------- voxel actors: clips, states, angles (pure) ----------
// Seconds a one-shot clip lasts when the scene drives a boss model (characters time their own clips).
export const CLIP_SECONDS = Object.freeze({ hit: 0.6, attack: 0.9, defeated: 1.4 });
// Progress 0..1 of a one-shot clip 'elapsed' seconds in. Looping and unknown clips have no progress (0).
export const clipK = (clip, elapsed) => (CLIP_SECONDS[clip] ? clamp(elapsed / CLIP_SECONDS[clip], 0, 1) : 0);

// A boss module's states are keyed by heroes still to strike (3, 2, 1, 0 = beaten). A missing state falls back to the next
// higher one that exists (a boss without a hurt look keeps its full one), then to the nearest lower one. null when empty.
export function stateKey(keys, n) {
  const have = [...new Set(keys.map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
  if (!have.length) return null;
  return have.find((k) => k >= n) ?? have[have.length - 1];
}

// Wardrobe directions are 45 degree steps (S = front, SE, E, ...); E = the character faces the viewer's right.
// yawOfDirection gives the model's rotation about +y; directionOfYaw the nearest named direction.
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const yawOfDirection = (dir) => Math.max(0, DIRECTIONS.indexOf(dir)) * OCTANT;
export const directionOfYaw = (yaw) => DIRECTIONS[((Math.round(yaw / OCTANT) % 8) + 8) % 8];
// Move angle a towards b along the short way by at most step (>= 0) radians.
export function approachAngle(a, b, step) {
  const d = wrapAngle(b - a);
  return Math.abs(d) <= step ? wrapAngle(b) : wrapAngle(a + Math.sign(d) * step);
}
// Dragging by dx px turns the model one octant per 38 px (the wardrobe's pace), to the right for a positive dx.
export const dragYaw = (from, dx, pxPerOctant = 38) => wrapAngle(from + (dx / pxPerOctant) * OCTANT);

// The combat stage turns everyone towards the fight, but only in three-quarter view, so faces still read from the default camera (+z):
// the yaw (about +y, 0 = facing +z) from a spot to what it fights, never more than 'cap' radians either way and never less than 'floor'
// in that direction (a figure standing in line with its target still turns a little).
export function faceYaw(from, to, { cap = 0.95, floor = 0 } = {}) {
  const dx = to.x - from.x, dz = to.z - from.z;
  if (Math.hypot(dx, dz) < 1e-6) return 0;
  const a = Math.atan2(dx, dz), s = a < 0 ? -1 : 1;
  return s * clamp(Math.abs(a), floor, cap);
}

// Seconds between the ambient fights, from a 0..1 roll each time: a hero swings every HERO_EVERY (one hero or another in turn, so about
// three times that apart per hero), the boss answers every BOSS_EVERY, the heroes cheer over a beaten boss every CHEER_EVERY.
export const AMBIENT = Object.freeze({ HERO_EVERY: [2.0, 3.0], BOSS_EVERY: [8, 12.5], CHEER_EVERY: [5, 8], FIRST: [1.5, 2.5], PAUSE_AFTER_EFFECT: 1.6 });
export const rollSeconds = ([lo, hi], u) => lo + (hi - lo) * clamp(u, 0, 1);

// Is the fight on? A boss with goals that is still standing: 'fight' (heroes in their stance, ambient attacks). An idle boss (no goals this
// month) is 'none' and a beaten one 'won': no combat, the heroes rest (or cheer over a beaten boss) and the boss holds its pose.
export function combatMode(boss) {
  if (!boss) return 'none';
  if (boss.beaten || boss.remaining <= 0) return 'won';
  if (boss.idle) return 'none';
  return 'fight';
}

// How far a hero turns towards the boss while it strikes: a fraction of the way from facing the camera (+z) to facing the boss.
export function aimYaw(from, to, fraction = 0.3) {
  const dx = to.x - from.x, dz = to.z - from.z;
  if (Math.hypot(dx, dz) < 1e-6) return 0;
  return wrapAngle(Math.atan2(dx, dz)) * fraction;
}
