// Shared multi-footprint staircase geometry, metadata, landing math, and 3D climb paths.
// Pure module, mirrored identically in server/src/game/shared/stairs.js and game/src/game/stairs.js.
//
// Coordinate convention (matches home-layout.js):
//   +x east, +z south, +y up, 1 cell = 1 world unit, STOREY = 3 world units (96 voxels at 32 vox/cell).
//   rot ∈ {0, 1, 2, 3} rotates counter-clockwise by rot * PI/2 about +Y:
//     rot 0: (lx, lz) -> ( lx,  lz)   (local +Z -> world +Z south)
//     rot 1: (lx, lz) -> ( lz, -lx)   (local +Z -> world +X east)
//     rot 2: (lx, lz) -> (-lx, -lz)   (local +Z -> world -Z north)
//     rot 3: (lx, lz) -> (-lz,  lx)   (local +Z -> world -X west)

export const STAIR_STOREY = 3;
export const STAIR_VOXELS_PER_CELL = 32;

export const STAIR_KINDS = Object.freeze([
  'ladder',
  'spiral',
  'straight-1xN',
  'straight-2xN',
  'l-shaped',
  'grand-winding',
]);

const KIND_SET = new Set(STAIR_KINDS);
const STRAIGHT_LENGTHS = Object.freeze([3, 4, 5]);
const L_TURNS = Object.freeze(['left', 'right']);

export const STAIR_CATALOG = Object.freeze({
  ladder: Object.freeze({
    kind: 'ladder',
    name: 'Loft Ladder',
    footprint: Object.freeze([1, 1]),
    description: 'Compact 1x1 wooden loft ladder with recessed top hatch.',
  }),
  spiral: Object.freeze({
    kind: 'spiral',
    name: 'Spiral Oak Staircase',
    footprint: Object.freeze([2, 2]),
    description: '2x2 sculptural oak-and-stone spiral staircase sweeping a full 360 degrees around a central newel.',
  }),
  'straight-1xN': Object.freeze({
    kind: 'straight-1xN',
    name: 'Straight Staircase',
    footprint: Object.freeze([1, 3]),
    lengths: STRAIGHT_LENGTHS,
    description: 'Single-width straight architectural flight (1x3, 1x4, or 1x5).',
  }),
  'straight-2xN': Object.freeze({
    kind: 'straight-2xN',
    name: 'Double Straight Staircase',
    footprint: Object.freeze([2, 3]),
    lengths: STRAIGHT_LENGTHS,
    description: 'Wide double-width ceremonial straight flight (2x3, 2x4, or 2x5).',
  }),
  'l-shaped': Object.freeze({
    kind: 'l-shaped',
    name: 'L-Shaped Staircase',
    footprint: Object.freeze([2, 3]),
    turns: L_TURNS,
    description: '2x3 quarter-turn staircase with a flat corner landing turning 90 degrees left or right.',
  }),
  'grand-winding': Object.freeze({
    kind: 'grand-winding',
    name: 'Grand Winding Staircase',
    footprint: Object.freeze([3, 3]),
    description: '3x3 sweeping ceremonial staircase ascending in a graceful curved sweep.',
  }),
});

// Exact integer cos/sin tables for quarter turns rot ∈ {0, 1, 2, 3} to avoid trig drift.
const COS = [1, 0, -1, 0];
const SIN = [0, 1, 0, -1];

function normRot(rot) {
  const n = Math.trunc(Number(rot ?? 0));
  if (!Number.isFinite(n)) return 0;
  return ((n % 4) + 4) % 4;
}

function clampStraightLength(length) {
  const n = Math.trunc(Number(length ?? 3));
  if (n === 4 || n === 5) return n;
  return 3;
}

// Rotate local offset (lx, lz) by rot * PI/2 about +Y (matching Three.js rotation.y).
export function rotateLocal(lx, lz, rot = 0) {
  const r = normRot(rot);
  const c = COS[r], s = SIN[r];
  return { x: lx * c + lz * s, z: -lx * s + lz * c };
}

// Normalize any stair descriptor { from?, to?, kind?, width?, length?, turn?, rot?, finish? }.
// Legacy stairs with no kind default cleanly to 1x1 ladder at rot 0.
export function stairSpec(raw = {}) {
  let rawKind = raw?.kind;
  if (rawKind === 'straight') rawKind = raw?.width === 2 ? 'straight-2xN' : 'straight-1xN';
  const kind = KIND_SET.has(rawKind) ? rawKind : 'ladder';
  const rot = normRot(raw?.rot);
  let width = 1, length = 1, turn = null;
  switch (kind) {
    case 'ladder':
      width = 1; length = 1;
      break;
    case 'spiral':
      width = 2; length = 2;
      break;
    case 'straight-1xN':
      width = 1; length = clampStraightLength(raw?.length);
      break;
    case 'straight-2xN':
      width = 2; length = clampStraightLength(raw?.length);
      break;
    case 'l-shaped':
      width = 2; length = 3;
      turn = raw?.turn === 'right' ? 'right' : 'left';
      break;
    case 'grand-winding':
      width = 3; length = 3;
      break;
  }
  const baseSize = [width, length];
  const size = rot % 2 ? [length, width] : [width, length];
  const finish = raw?.finish ?? null;
  return { kind, width, length, turn, rot, finish, baseSize, size };
}

// Local (rot = 0) bottom entry and top exit landing offsets relative to stair footprint center.
export function localLandings(spec) {
  const { kind, length, turn } = spec.baseSize ? spec : stairSpec(spec);
  switch (kind) {
    case 'ladder':
      return { bottom: { x: 0, z: 1 }, top: { x: 0, z: 1 } };
    case 'spiral':
      return { bottom: { x: 0.5, z: 1.5 }, top: { x: 0.5, z: 1.5 } };
    case 'straight-1xN':
    case 'straight-2xN': {
      const dz = length / 2 + 0.5;
      return { bottom: { x: 0, z: dz }, top: { x: 0, z: -dz } };
    }
    case 'l-shaped': {
      const dir = turn === 'right' ? 1 : -1;
      // turn 'left' (dir = -1): bottom (+0.5, +2), top (-1.5, -1)
      // turn 'right' (dir = +1): bottom (-0.5, +2), top (+1.5, -1)
      return { bottom: { x: -0.5 * dir, z: 2 }, top: { x: 1.5 * dir, z: -1 } };
    }
    case 'grand-winding':
      return { bottom: { x: 0, z: 2 }, top: { x: 0, z: -2 } };
    default:
      return { bottom: { x: 0, z: 1 }, top: { x: 0, z: 1 } };
  }
}

// World-space integer bounding box { x0, x1, z0, z1 } of a stair centered at endpoint.{x, z}.
export function stairBounds(endpoint, rawSpec) {
  const spec = rawSpec?.size ? rawSpec : stairSpec(rawSpec);
  const [rw, rd] = spec.size;
  const x0 = Math.round(endpoint.x - rw / 2);
  const z0 = Math.round(endpoint.z - rd / 2);
  return { x0, x1: x0 + rw, z0, z1: z0 + rd };
}

// All occupied integer world cells [cx, cz] inside the stair footprint centered at endpoint.{x, z}.
export function cellsOfStair(endpoint, rawSpec) {
  const { x0, x1, z0, z1 } = stairBounds(endpoint, rawSpec);
  const cells = [];
  for (let cx = x0; cx < x1; cx++) {
    for (let cz = z0; cz < z1; cz++) {
      cells.push([cx, cz]);
    }
  }
  return cells;
}

// Grid cell(s) covered by a landing point. Usually 1 cell; 2 cells when straddling an integer boundary (e.g. 2-wide straight).
export function landingCells(landing) {
  const xInt = Math.abs(landing.x - Math.round(landing.x)) < 1e-6;
  const zInt = Math.abs(landing.z - Math.round(landing.z)) < 1e-6;
  const xs = xInt ? [Math.round(landing.x) - 1, Math.round(landing.x)] : [Math.floor(landing.x)];
  const zs = zInt ? [Math.round(landing.z) - 1, Math.round(landing.z)] : [Math.floor(landing.z)];
  const out = [];
  for (const cx of xs) for (const cz of zs) out.push([cx, cz]);
  return out;
}

// Compute rotated world-space bottom and top landings for an upward (or downward) stair pair.
export function stairLandings(from, to, rawSpec) {
  const spec = rawSpec?.size ? rawSpec : stairSpec(rawSpec);
  const { bottom, top } = localLandings(spec);
  const bOff = rotateLocal(bottom.x, bottom.z, spec.rot);
  const tOff = rotateLocal(top.x, top.z, spec.rot);
  const up = (to?.level ?? 1) >= (from?.level ?? 0);
  const fromOff = up ? bOff : tOff;
  const toOff = up ? tOff : bOff;
  return {
    landingFrom: { x: from.x + fromOff.x, z: from.z + fromOff.z },
    landingTo: { x: to.x + toOff.x, z: to.z + toOff.z },
  };
}

// Produce a complete normalized stair record preserving endpoints, architectural metadata,
// rotated footprint size, bounding boxes, and walkable bottom/top landings.
export function normalizeStair(raw) {
  const from = { space: raw.from.space, level: raw.from.level, x: raw.from.x, z: raw.from.z };
  const to = { space: raw.to.space, level: raw.to.level, x: raw.to.x, z: raw.to.z };
  const spec = stairSpec(raw);
  const { landingFrom, landingTo } = stairLandings(from, to, spec);
  const boxFrom = stairBounds(from, spec);
  const boxTo = stairBounds(to, spec);
  return {
    from,
    to,
    kind: spec.kind,
    width: spec.width,
    length: spec.length,
    turn: spec.turn,
    rot: spec.rot,
    finish: spec.finish,
    size: spec.size,
    landingFrom,
    landingTo,
    boxFrom,
    boxTo,
  };
}

const clamp01 = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v);
const wrapAngle = (a) => ((a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;

// Sample a centered-voxel climb polyline (group.userData.path, 32 voxels/cell at rot=0)
// anchored cleanly from bottom landing (t = 0) through every tread point to top landing (t = 1).
function sampleLocalVoxelPath(spec, voxelPath, t, riseH) {
  const { bottom, top } = localLandings(spec);
  const yScale = riseH / STAIR_STOREY;
  const pts = [{ x: bottom.x, y: 0, z: bottom.z }];
  for (const pt of voxelPath) {
    if (!Array.isArray(pt) || pt.length < 3) continue;
    const lx = Number(pt[0]) / STAIR_VOXELS_PER_CELL;
    const ly = (Number(pt[1]) / STAIR_VOXELS_PER_CELL) * yScale;
    const lz = Number(pt[2]) / STAIR_VOXELS_PER_CELL;
    if (!Number.isFinite(lx) || !Number.isFinite(ly) || !Number.isFinite(lz)) continue;
    const prev = pts[pts.length - 1];
    if (Math.hypot(lx - prev.x, ly - prev.y, lz - prev.z) > 1e-4) {
      pts.push({ x: lx, y: ly, z: lz });
    }
  }
  const last = pts[pts.length - 1];
  if (Math.hypot(top.x - last.x, riseH - last.y, top.z - last.z) > 1e-4) {
    pts.push({ x: top.x, y: riseH, z: top.z });
  }
  if (pts.length < 2) return null;

  const segYaw = (idx) => {
    // Prefer the segment's own horizontal heading; if purely vertical, look at adjacent segments.
    const check = (i) => {
      if (i < 0 || i >= pts.length - 1) return null;
      const dx = pts[i + 1].x - pts[i].x, dz = pts[i + 1].z - pts[i].z;
      return Math.hypot(dx, dz) > 1e-5 ? Math.atan2(dx, dz) : null;
    };
    const direct = check(idx);
    if (direct !== null) return direct;
    for (let d = 1; d < pts.length; d++) {
      const fwd = check(idx + d);
      if (fwd !== null) return fwd;
      const bwd = check(idx - d);
      if (bwd !== null) return bwd;
    }
    return Math.PI;
  };

  if (t <= 0) return { x: bottom.x, y: 0, z: bottom.z, yaw: segYaw(0) };
  if (t >= 1) return { x: top.x, y: riseH, z: top.z, yaw: segYaw(pts.length - 2) };

  const cum = [0];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    total += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    cum.push(total);
  }
  if (total <= 1e-6) return { x: bottom.x, y: 0, z: bottom.z, yaw: Math.PI };

  const target = t * total;
  let seg = pts.length - 2;
  for (let i = 0; i < pts.length - 1; i++) {
    if (target <= cum[i + 1]) { seg = i; break; }
  }
  const segLen = cum[seg + 1] - cum[seg];
  const f = segLen > 1e-9 ? (target - cum[seg]) / segLen : 0;
  const a = pts[seg], b = pts[seg + 1];
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f,
    yaw: segYaw(seg),
  };
}

// Local (rot = 0) 3D fallback trajectory from bottom landing (t = 0) to top landing (t = 1).
// Used when art group.userData.path is absent (e.g. server or headless nav/controller tests).
// Returns { x, y, z, yaw } where y ∈ [0, riseH] and yaw is local facing angle (+z = 0, -z = PI, +x = PI/2, -x = -PI/2).
function sampleLocalClimb(spec, t, riseH) {
  const { kind, length, turn } = spec;
  const { bottom, top } = localLandings(spec);

  if (kind === 'ladder') {
    if (t <= 0) return { x: bottom.x, y: 0, z: bottom.z, yaw: Math.PI };
    if (t >= 1) return { x: top.x, y: riseH, z: top.z, yaw: 0 };
    const rise = clamp01((t - 0.15) / 0.55);
    const z = t < 0.7
      ? 1 - (Math.min(0.5, t / 0.3) + 0.875 * rise)
      : 1 - 1.375 * (1 - t) / 0.3;
    return { x: 0, y: rise * riseH, z, yaw: t < 0.7 ? Math.PI : 0 };
  }

  if (kind === 'spiral') {
    // Full 360° clockwise spiral helix around central newel (r = 20 voxels = 0.625 cells):
    // Enters from +Z (south, a = 0.5*PI), curves through west (PI), north (1.5*PI), east (2.0*PI)
    // back to +Z (2.5*PI), then steps cleanly south onto the upper landing (+0.5, +1.5).
    const R = 20 / STAIR_VOXELS_PER_CELL;
    const a0 = 0.5 * Math.PI;
    const sweep = 2.0 * Math.PI; // full 360 degrees
    if (t <= 0) return { x: bottom.x, y: 0, z: bottom.z, yaw: Math.atan2(-0.5, R - 1.5) };
    if (t >= 1) return { x: top.x, y: riseH, z: top.z, yaw: 0 };
    if (t < 0.12) {
      const f = t / 0.12;
      const sx = bottom.x, sz = bottom.z;
      const ex = Math.cos(a0) * R, ez = Math.sin(a0) * R;
      return { x: sx + (ex - sx) * f, y: 0, z: sz + (ez - sz) * f, yaw: Math.atan2(ex - sx, ez - sz) };
    }
    if (t <= 0.88) {
      const u = (t - 0.12) / 0.76;
      const a = a0 + u * sweep;
      return {
        x: Math.cos(a) * R,
        y: u * riseH,
        z: Math.sin(a) * R,
        yaw: Math.atan2(-Math.sin(a), Math.cos(a)),
      };
    }
    const f = (t - 0.88) / 0.12;
    const sx = Math.cos(a0 + sweep) * R, sz = Math.sin(a0 + sweep) * R;
    const ex = top.x, ez = top.z;
    return { x: sx + (ex - sx) * f, y: riseH, z: sz + (ez - sz) * f, yaw: Math.atan2(ex - sx, ez - sz) };
  }

  if (kind === 'straight-1xN' || kind === 'straight-2xN') {
    if (t <= 0) return { x: bottom.x, y: 0, z: bottom.z, yaw: Math.PI };
    if (t >= 1) return { x: top.x, y: riseH, z: top.z, yaw: Math.PI };
    const total = length + 1;
    const z = bottom.z - t * total;
    const f0 = 0.5 / total;
    const f1 = 1 - f0;
    const rise = clamp01((t - f0) / (f1 - f0));
    return { x: 0, y: rise * riseH, z, yaw: Math.PI };
  }

  if (kind === 'l-shaped') {
    // Matches Nitocris's 2x3 L-shaped geometry:
    // Lower flight climbs 0 -> y=64 (2/3 * STOREY), flat quarter landing in back corner at y=64,
    // upper flight climbs y=64 -> y=96 turning 90° (-X for 'left', +X for 'right').
    const dir = turn === 'right' ? 1 : -1;
    const lxLower = -0.5 * dir;
    const exitYaw = dir * Math.PI / 2;
    const midY = (2 / 3) * riseH;
    if (t <= 0) return { x: bottom.x, y: 0, z: bottom.z, yaw: Math.PI };
    if (t >= 1) return { x: top.x, y: riseH, z: top.z, yaw: exitYaw };
    // 0.00..0.10: step from bottom landing (lxLower, +2.0) to first riser (lxLower, +1.5)
    if (t < 0.10) {
      const f = t / 0.10;
      return { x: lxLower, y: 0, z: 2.0 - 0.5 * f, yaw: Math.PI };
    }
    // 0.10..0.56: climb lower flight north to quarter landing edge (lxLower, -0.5), y: 0 -> 2/3*riseH
    if (t < 0.56) {
      const f = (t - 0.10) / 0.46;
      return { x: lxLower, y: midY * f, z: 1.5 - 2.0 * f, yaw: Math.PI };
    }
    // 0.56..0.70: flat 90-degree turn across quarter landing (y = 2/3*riseH) via quadratic Bezier
    if (t < 0.70) {
      const f = (t - 0.56) / 0.14;
      const om = 1 - f;
      // P0 = (lxLower, -0.5), P1 = (lxLower, -1.0), P2 = (0, -1.0)
      const x = om * om * lxLower + 2 * om * f * lxLower;
      const z = om * om * (-0.5) + 2 * om * f * (-1.0) + f * f * (-1.0);
      const dx = 2 * f * (0 - lxLower);
      const dz = 2 * om * (-0.5);
      return { x, y: midY, z, yaw: Math.atan2(dx, dz) };
    }
    // 0.70..0.90: climb upper flight sideways from (0, -1.0) to (dir * 1.0, -1.0), y: 2/3*riseH -> riseH
    if (t < 0.90) {
      const f = (t - 0.70) / 0.20;
      return { x: dir * f, y: midY + (riseH - midY) * f, z: -1.0, yaw: exitYaw };
    }
    // 0.90..1.00: step off top riser (dir * 1.0, -1.0) onto top landing (dir * 1.5, -1.0)
    const f = (t - 0.90) / 0.10;
    return { x: dir * (1.0 + 0.5 * f), y: riseH, z: -1.0, yaw: exitYaw };
  }

  if (kind === 'grand-winding') {
    if (t <= 0) return { x: bottom.x, y: 0, z: bottom.z, yaw: Math.PI };
    if (t >= 1) return { x: top.x, y: riseH, z: top.z, yaw: Math.PI };
    // 0.00..0.12: step onto flared south starter steps (0, +2.0) -> (0, +1.5)
    if (t < 0.12) {
      const f = t / 0.12;
      return { x: 0, y: 0, z: 2.0 - 0.5 * f, yaw: Math.PI };
    }
    // 0.12..0.88: graceful S-curved ceremonial ascent from (0, +1.5) to (0, -1.5)
    if (t <= 0.88) {
      const u = (t - 0.12) / 0.76;
      const amp = 0.42;
      const x = amp * Math.sin(u * Math.PI * 2);
      const z = 1.5 - 3.0 * u;
      const dx = amp * Math.PI * 2 * Math.cos(u * Math.PI * 2);
      const dz = -3.0;
      return { x, y: u * riseH, z, yaw: Math.atan2(dx, dz) };
    }
    // 0.88..1.00: step out onto north upper gallery landing (0, -1.5) -> (0, -2.0)
    const f = (t - 0.88) / 0.12;
    return { x: 0, y: riseH, z: -1.5 - 0.5 * f, yaw: Math.PI };
  }

  return { x: 0, y: clamp01(t) * riseH, z: 0, yaw: Math.PI };
}

// Sample the true 3D world trajectory of a flight for t ∈ [0, 1] from bottom landing to top landing.
// If the flight carries an art climb polyline (`flight.climbPath` or `flight.path`, centred voxels at rot=0),
// samples it directly so feet stay locked to the exact sculpted treads; otherwise falls back to pure-math trajectory.
export function sampleClimbPath(flight, rawT, storey = STAIR_STOREY) {
  const t = clamp01(Number(rawT ?? 0));
  const spec = stairSpec(flight);
  const upFlight = (flight.to?.level ?? 1) >= (flight.from?.level ?? 0);
  const lower = upFlight ? flight.from : flight.to;
  const upper = upFlight ? flight.to : flight.from;
  const baseY = (lower?.level ?? 0) * storey;
  const riseH = ((upper?.level ?? ((lower?.level ?? 0) + 1)) - (lower?.level ?? 0)) * storey;
  const artPath = Array.isArray(flight?.climbPath) && flight.climbPath.length >= 2
    ? flight.climbPath
    : (Array.isArray(flight?.path) && flight.path.length >= 2 ? flight.path : null);
  const local = (artPath && sampleLocalVoxelPath(spec, artPath, t, riseH))
    ?? sampleLocalClimb(spec, t, riseH);
  const rotOff = rotateLocal(local.x, local.z, spec.rot);
  // Blend center offset cleanly if lower/upper centers ever differ (normally identical).
  const cx = lower.x + ((upper?.x ?? lower.x) - lower.x) * t;
  const cz = lower.z + ((upper?.z ?? lower.z) - lower.z) * t;
  return {
    x: cx + rotOff.x,
    y: baseY + local.y,
    z: cz + rotOff.z,
    yaw: wrapAngle(local.yaw + spec.rot * Math.PI / 2),
  };
}
