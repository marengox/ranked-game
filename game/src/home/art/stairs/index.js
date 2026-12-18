// Staircase art kit: ladder [1,1], spiral [2,2], straight-1xN / straight-2xN [w,N], l-shaped [2,3], grand-winding [3,3].
// Each family module returns plain data (sculpt volumes centred on the footprint, entry on +Z at rot 0); this file bakes
// it once per (kind, up, width, length, turn, finish) and hands the engine a THREE.Group to place and rotate.
// buildStairArt(THREE, spec) -> THREE.Group
//   spec: { kind, up?, width?, length?, turn?, finish?, flight? }  (up defaults to flight.to.level > flight.from.level)
//   group.userData = { kind, footprint, entry, exit, path }; every mesh gets userData.stair = spec.flight ?? spec.
// OWNER: Nitocris (art). Placement, rotation, navigation and the climb tween belong to the home/hall runtime.
import { toGeometry, RAMPS } from '../../../voxel/engine.js';
import { VOXEL } from '../../../voxel/contract.js';

import ladder from './ladder.js';
import spiral from './spiral.js';
import straight, { straight1, straight2 } from './straight.js';
import lShaped from './l-shaped.js';
import grandWinding from './grand-winding.js';

// 'straight' takes width from the spec (1 or 2); 'straight-1xN' / 'straight-2xN' fix it.
const families = new Map([ladder, spiral, straight, straight1, straight2, lShaped, grandWinding].map((art) => [art.id, art]));
const ALIAS = {};
export const stairArtIds = () => [...families.keys()];
export const stairArt = (kind) => families.get(kind) ?? families.get(ALIAS[kind]) ?? null;
export function registerStairArt(art) { families.set(art.id, art); }   // for node tests without import.meta.glob

const cache = new Map();
// data.ramps: optional named material ramps [top, base, mid, shade, dark] (e.g. a true crimson runner whose top face
// stays crimson; '#hex' voxels get their top face lifted towards grey by hexRamp).
function bake(THREE, volume, scale, ramps) {
  if (!volume) return null;
  return toGeometry(THREE, volume.grid, { scale, origin: volume.min.map((n) => -n), outline: false, ao: false, eps: 0, ramps: ramps ? { ...RAMPS, ...ramps } : RAMPS });
}
export function stairArtData(spec) {
  const art = stairArt(spec.kind);
  if (!art) throw new Error(`Unknown staircase kind: ${spec.kind}`);
  const up = spec.up ?? (spec.flight ? spec.flight.to.level > spec.flight.from.level : true);
  const width = spec.width ?? (spec.kind === 'straight-2xN' ? 2 : undefined);
  return { art, up, opts: { up, width, length: spec.length, turn: spec.turn, finish: spec.finish } };
}

export function buildStairArt(THREE, spec) {
  const { art, up, opts } = stairArtData(spec);
  const key = JSON.stringify([art.id, opts]);
  let baked = cache.get(key);
  if (!baked) {
    const data = art.build(opts);
    const scale = data.scale ?? VOXEL;
    baked = { data, body: bake(THREE, data.body, scale, data.ramps), glow: bake(THREE, data.glow, scale, data.ramps) };
    cache.set(key, baked);
  }
  const { data } = baked;
  const group = new THREE.Group();
  group.name = up ? 'stairs:up' : 'stairs:down';
  group.userData = { kind: art.id, footprint: data.footprint, entry: data.entry, exit: data.exit, path: data.path };
  const tag = spec.flight ?? spec;
  const body = new THREE.Mesh(baked.body, new THREE.MeshLambertMaterial({ vertexColors: true }));
  body.name = group.name; body.userData.stair = tag; body.castShadow = body.receiveShadow = true;
  group.add(body);
  if (baked.glow) {
    const glow = new THREE.Mesh(baked.glow, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xff9f35, emissiveIntensity: 0.6 }));
    glow.name = group.name + ':glow'; glow.userData.stair = tag; glow.userData.glow = true;
    group.add(glow);
  }
  return group;
}
// Geometry is shared between every placement of the same key; call when a home/hall unloads for good.
export function disposeStairArt() { for (const b of cache.values()) { b.body?.dispose(); b.glow?.dispose(); } cache.clear(); }
