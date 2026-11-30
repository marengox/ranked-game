// Composition: base body + identity (hair, face) + worn items -> one voxel grid per bone, plus the held and attached
// models. Pure and synchronous (no three.js, no DOM), so it runs in node tests. The 3D twin of src/assets/compose.js.
//
//   createComposer({ itemArt, body, warn }) -> { compose({ player, appearance?, loadout, mannequin? }), clear() }
//   composeGrids({ player, appearance?, loadout, mannequin?, itemArt, body, warn }) -> Composition   (one-shot, no cache)
//
//   itemArt(id) -> item module | null     default: the registry (items/<id>.js)
//   body        { baseGrids(appearance?), identityGrids(appearanceOrPlayerId) }   default: the real body (body/index.js)
//               or the stand-in
//
// Appearance (src/game/appearance.js; docs/ranked-game-home.md): compose({ appearance }) is normalised with
// validateAppearance (missing fields come from the player's default; a bad one is reported once and the player's
// default is used) and handed to the body: baseGrids(appearance) for the skin, identityGrids(appearance) for hair, face,
// eyewear. With no appearance the body gets baseGrids() and identityGrids(player id), which it maps to the default look
// (so existing callers are unchanged). The caches work on CONTENT: a bone's grid is the very same object whenever its base,
// identity, hides and items are the same, so changing a hairstyle or an eye colour makes a new head grid only (a skin
// tone makes new grids for every bone), and a look identical to another shares its grids.
//
// Mannequin (compose({ mannequin: true }), the armor stand's figure): the base is rig/mannequin.js (wood, same
// proportions), there is no identity (no hair, face, blink) and the composition's ramps include MANNEQUIN_RAMPS.
//   warn(key, message)                    called once per problem; default console.error
//
//   Composition = {
//     grids:   { [bone]: Grid3 }          every bone in GRIDS, each exactly GRIDS[bone].size. The SAME object is
//                                         returned while a bone's inputs are unchanged (compare by identity to remesh)
//     blink:   { head: Grid3 } | null     the head with its eyes shut, when the body provides it and the face shows
//     held:    [{ slot, id, anchor: 'gripR' | 'gripL', model, grip, rotate, animate }]
//     attached:[{ slot, id, anchor: 'back' | 'crown', model, at, animate }]
//                                         model = Grid3 | Model (see model.js); grip / at = the voxel point of a Grid3
//                                         that sits on the anchor (a Model positions its parts relative to the anchor)
//     hides:   { hair: null | 'top' | 'all', face: boolean }
//     ramps:   { [name]: ramp }           RAMPS + the equipped items' own ramps (pass to meshData / toMesh)
//     appearance: object | null           the normalised appearance used (null: the body's default for the player, or a mannequin)
//     mannequin: boolean
//     items:   [{ slot, id }]             what was actually applied, in paint order
//   }
//
// Rules (the same as the 2D composer, so items behave the same way):
//   - Missing art, unknown ids and items in a slot that is not theirs are ignored. The catalog decides an item's slot.
//   - Paint order per bone: the base body, hair, the top of the hair (unless hidden), the face (unless hidden), then
//     worn items in WORN_ORDER (later wins). 'aura' is the scene's. Items hide with hides: { hair: 'all' | 'top',
//     face: true } ('crown' is accepted for 'top').
//   - An item builder that throws, or returns a wrong-sized grid or an unknown material, is ignored for that bone
//     (reported once through warn); it never takes the character down.
import { Grid3, merge, clone, RAMPS } from '../engine.js';
import { itemById } from '../../game/catalog.js';
import { GRIDS, ANCHORS } from '../body/skeleton.js';
import { makeKit } from './kit.js';
import { defaultBody, defaultItemArt } from './registry.js';
import { mannequinGrids, MANNEQUIN_RAMPS } from './mannequin.js';
import { validateAppearance, defaultAppearance, appearanceKey } from '../../game/appearance.js';

// Paint order of the worn slots (later wins): trousers under boots under the tunic under the belt; a face item over
// the face, a hat over everything. 'hair' is for future hair items (identity hair is painted before all of them).
export const WORN_ORDER = Object.freeze(['legs', 'feet', 'torso', 'belt', 'hair', 'face', 'head']);
export const HELD_SLOTS = Object.freeze({ mainHand: { anchor: 'gripR', hand: 'R' }, offHand: { anchor: 'gripL', hand: 'L' } });
export const ATTACH_ANCHORS = Object.freeze(['back', 'crown']);
export const GRID_BONES = Object.keys(GRIDS);

const HEX = /^#[0-9a-fA-F]{6}$/;
export const isGrid = (g) => !!g && Number.isInteger(g.w) && Number.isInteger(g.h) && Number.isInteger(g.d) && Array.isArray(g.v) && g.v.length === g.w * g.h * g.d;
const isModel = (m) => !!m && typeof m.parts === 'object' && m.parts !== null && !isGrid(m);
const sameSize = (g, size) => g.w === size[0] && g.h === size[1] && g.d === size[2];
const RAMP_OK = (r) => Array.isArray(r) && r.length >= 5 && r.every((c) => HEX.test(c));

// A short content hash of a grid (two 32-bit FNV-style lanes), so equal grids get equal ids whatever object they live in.
function hashGrid(g) {
  let a = 2166136261, b = 5381;
  const mix = (n) => { a = Math.imul(a ^ n, 16777619); b = (Math.imul(b, 33) + n) | 0; };
  mix(g.w); mix(g.h); mix(g.d);
  for (const m of g.v) {
    if (!m) { mix(0); continue; }
    for (let i = 0; i < m.length; i++) mix(m.charCodeAt(i));
    mix(1);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

// ---- item ramps: an item may declare ramps: { name: [highlight, base, mid, shadow, outline] }. They are renamed
// "<item id>:<name>" when painted, so two items can never clash and an item can shadow a global ramp.
const qualifiedRamps = (art) => Object.fromEntries(Object.entries(art.ramps ?? {}).filter(([, r]) => RAMP_OK(r)).map(([k, r]) => [art.id + ':' + k, r]));
function qualify(g, art) {
  if (!art.ramps) return g;
  const names = new Set(Object.keys(art.ramps)), out = clone(g);
  for (let i = 0; i < out.v.length; i++) { const m = out.v[i]; if (m && names.has(m)) out.v[i] = art.id + ':' + m; }
  return out;
}
// First voxel material that cannot be drawn, or null.
function badMaterial(g, ramps) {
  for (const m of g.v) if (m && !(typeof m === 'string' && (HEX.test(m) || ramps[m]))) return m;
  return null;
}

export function createComposer({ itemArt = defaultItemArt, body = defaultBody(), warn } = {}) {
  const warned = new Set();
  const say = (key, message) => {
    if (warned.has(key)) return;
    warned.add(key);
    (warn ?? ((k, m) => console.error('voxel: ' + m)))(key, message);
  };
  const boneCache = new Map();   // key -> Grid3
  const modelCache = new Map();  // key -> built held/attached entry (null when invalid)
  const baseCache = new Map();   // look key -> { grids, ids: { [bone]: content id } }
  const identCache = new Map();  // look key -> identity
  let mannequinBase = null;
  const MAX = 600;

  // The look: the normalised appearance (or null), the key the caches use, and what the body is asked for.
  function lookOf(player, appearance) {
    if (appearance == null) return { app: null, key: 'p:' + player, arg: player };
    try {
      const app = validateAppearance(appearance, defaultAppearance(player));
      return { app, key: 'a:' + appearanceKey(app), arg: app };
    } catch (e) {
      say('appearance:' + player + ':' + e.message, `appearance for "${player}": ${e.message}; using the default look`);
      return { app: null, key: 'p:' + player, arg: player };
    }
  }
  const checked = (given, out, label) => {
    for (const bone of GRID_BONES) {
      const g = given?.[bone];
      if (isGrid(g) && sameSize(g, GRIDS[bone].size)) out[bone] = g;
      else { say(label + ':' + bone, `body: baseGrids().${bone} must be a Grid3 of ${GRIDS[bone].size.join('x')}`); out[bone] = Grid3(...GRIDS[bone].size); }
    }
    return out;
  };
  function base(look, mannequin) {
    if (mannequin) {
      if (!mannequinBase) { const grids = mannequinGrids(); mannequinBase = { grids, ids: Object.fromEntries(GRID_BONES.map((b) => [b, 'M' + hashGrid(grids[b])])) }; }
      return mannequinBase;
    }
    const k = look.app ? look.key : 'default'; // the default look is shared by every player (the body has one base)
    if (baseCache.has(k)) return baseCache.get(k);
    let given;
    try { given = look.app ? body.baseGrids(look.app) : body.baseGrids(); }
    catch (e) { say('base:throw:' + look.key, 'body: baseGrids(appearance) threw: ' + e.message); given = body.baseGrids(); }
    const grids = checked(given, {}, 'base'), ids = Object.fromEntries(GRID_BONES.map((b) => [b, hashGrid(grids[b])]));
    const entry = { grids, ids };
    if (baseCache.size >= 64) baseCache.clear();
    baseCache.set(k, entry);
    return entry;
  }
  const NO_IDENTITY = Object.freeze({ hair: {}, hairTop: {}, face: {}, blink: {}, bones: new Set(), ids: {} });
  function identity(look, player, mannequin) {
    if (mannequin) return NO_IDENTITY;
    if (identCache.has(look.key)) return identCache.get(look.key);
    let given;
    try { given = body.identityGrids?.(look.arg) ?? {}; }
    catch (e) {
      say('ident:throw:' + look.key, `body: identityGrids(${look.app ? 'appearance' : '"' + player + '"'}) threw: ${e.message}`);
      try { given = look.app ? body.identityGrids?.(player) ?? {} : {}; } catch { given = {}; }
    }
    const out = { hair: {}, hairTop: {}, face: {}, blink: {}, bones: new Set(), ids: {} };
    for (const part of ['hair', 'hairTop', 'face', 'blink']) {
      for (const [bone, g] of Object.entries(given[part] ?? {})) {
        if (!GRIDS[bone]) continue;
        if (!isGrid(g) || !sameSize(g, GRIDS[bone].size)) { say('ident:' + look.key + part + bone, `body: identityGrids("${player}").${part}.${bone} must be a Grid3 of ${GRIDS[bone].size.join('x')}`); continue; }
        out[part][bone] = g; out.bones.add(bone);
      }
    }
    for (const bone of out.bones) out.ids[bone] = ['hair', 'hairTop', 'face', 'blink'].map((p) => (out[p][bone] ? hashGrid(out[p][bone]) : '-')).join('.');
    if (identCache.size >= 200) identCache.clear();
    identCache.set(look.key, out);
    return out;
  }

  // The equipped items we can use, as { slot, id, art }, in a stable order: worn (WORN_ORDER), then held, then back.
  function equipped(loadout) {
    const out = [];
    for (const slot of [...WORN_ORDER, ...Object.keys(HELD_SLOTS), 'back']) {
      const id = loadout?.[slot];
      if (!id) continue;
      const meta = itemById(id);
      if (meta && meta.slot !== slot) continue; // an item only works in its own slot
      const art = itemArt(id);
      if (art && typeof art === 'object') out.push({ slot, id, art });
    }
    return out;
  }
  function hidesOf(items) {
    const hair = items.some((i) => i.art.hides?.hair === 'all') ? 'all' : items.some((i) => i.art.hides?.hair === 'top' || i.art.hides?.hair === 'crown') ? 'top' : null;
    return { hair, face: items.some((i) => i.art.hides?.face === true) };
  }

  function paintBone(bone, ident, bs, hides, contributors, ramps, variant) {
    const g = clone(bs.grids[bone]);
    if (hides.hair !== 'all' && ident.hair[bone]) merge(g, ident.hair[bone]);
    if (!hides.hair && ident.hairTop[bone]) merge(g, ident.hairTop[bone]);
    if (!hides.face && ident.face[bone]) merge(g, ident.face[bone]);
    for (const { slot, id, art } of contributors) {
      const key = id + ':' + bone;
      try {
        const kit = makeKit({ bone, slot, body: bs.grids[bone], below: clone(g) });
        const res = art.worn[bone](kit);
        if (!isGrid(res)) throw new Error('did not return a Grid3');
        if (!sameSize(res, GRIDS[bone].size)) throw new Error(`returned ${res.w}x${res.h}x${res.d}, the ${bone} grid is ${GRIDS[bone].size.join('x')}`);
        const fixed = qualify(res, art), bad = badMaterial(fixed, ramps);
        if (bad !== null) throw new Error('unknown material ' + JSON.stringify(bad));
        merge(g, fixed);
      } catch (e) { say('worn:' + key, `item ${id}: worn.${bone}: ${e.message}`); }
    }
    if (variant === 'blink' && !hides.face) {
      const open = ident.face[bone], shut = ident.blink[bone];
      if (open && shut) for (let i = 0; i < g.v.length; i++) if (g.v[i] === open.v[i] && shut.v[i] && shut.v[i] !== open.v[i]) g.v[i] = shut.v[i];
    }
    return g;
  }

  // The held / attached model of an item (cached). kind: 'held' | 'attached'.
  function modelFor(kind, { slot, id, art }) {
    const key = kind + ':' + slot + ':' + id;
    if (modelCache.has(key)) return modelCache.get(key);
    const spec = kind === 'held' ? art.held : art.attached;
    let out = null;
    try {
      if (typeof spec?.model !== 'function') throw new Error('model must be a function (kit) => Grid3 | Model');
      const anchor = kind === 'held' ? HELD_SLOTS[slot].anchor : spec.anchor ?? 'back';
      if (kind === 'attached' && !ATTACH_ANCHORS.includes(anchor)) throw new Error('anchor must be ' + ATTACH_ANCHORS.map((a) => "'" + a + "'").join(' or '));
      const model = spec.model(makeKit({ kind, slot, hand: HELD_SLOTS[slot]?.hand ?? null }));
      if (isGrid(model)) { /* single part */ }
      else if (isModel(model) && Object.values(model.parts).length && Object.values(model.parts).every((p) => isGrid(p.grid))) { /* parts */ }
      else throw new Error('model must return a Grid3 or a Model { parts: { name: { grid, pivot, at } } }');
      // held / attached models are their own meshes, so their ramps stay unqualified: RAMPS + the item's + the model's + the part's
      const parts = isGrid(model) ? [{ grid: model }] : Object.values(model.parts);
      for (const p of parts) { const bad = badMaterial(p.grid, { ...RAMPS, ...art.ramps, ...(isGrid(model) ? null : model.ramps), ...p.ramps }); if (bad !== null) throw new Error('unknown material ' + JSON.stringify(bad)); }
      const point = (spec[kind === 'held' ? 'grip' : 'at'] ?? [0, 0, 0]).map(Number);
      if (point.length !== 3 || point.some((n) => !Number.isFinite(n))) throw new Error((kind === 'held' ? 'grip' : 'at') + ' must be [x, y, z]');
      out = { slot, id, anchor, model, ramps: art.ramps ?? null, animate: typeof art.animate === 'function' ? art.animate : null };
      if (kind === 'held') { out.grip = point; out.rotate = Array.isArray(spec.rotate) ? spec.rotate.slice(0, 3).map(Number) : null; } else out.at = point;
    } catch (e) { say('model:' + key, `item ${id}: ${kind}: ${e.message}`); }
    modelCache.set(key, out);
    return out;
  }

  function compose({ player, appearance, loadout, mannequin = false }) {
    const items = equipped(loadout), hides = hidesOf(items);
    const ramps = { ...RAMPS, ...(mannequin ? MANNEQUIN_RAMPS : null) };
    for (const it of items) Object.assign(ramps, qualifiedRamps(it.art));
    const look = mannequin ? { app: null, key: 'mannequin', arg: null } : lookOf(player, appearance);
    const bs = base(look, mannequin), ident = identity(look, player, mannequin), grids = {}, applied = new Set();
    let blink = null;
    for (const bone of GRID_BONES) {
      const contributors = items.filter((i) => typeof i.art.worn?.[bone] === 'function');
      const sig = [bone, bs.ids[bone], ident.bones.has(bone) ? ident.ids[bone] + ':' + hides.hair + ':' + hides.face : '', ...contributors.map((c) => c.slot + '=' + c.id)].join('|');
      const hit = boneCache.get(sig);
      grids[bone] = hit ?? paintBone(bone, ident, bs, hides, contributors, ramps, 'open');
      if (!hit) { if (boneCache.size >= MAX) boneCache.clear(); boneCache.set(sig, grids[bone]); }
      for (const c of contributors) applied.add(c.slot);
      if (ident.blink[bone] && !hides.face) {
        const bsig = sig + '|blink';
        const bh = boneCache.get(bsig) ?? paintBone(bone, ident, bs, hides, contributors, ramps, 'blink');
        boneCache.set(bsig, bh);
        (blink ??= {})[bone] = bh;
      }
    }
    const held = [], attached = [];
    for (const it of items) {
      if (HELD_SLOTS[it.slot] && it.art.held) { const h = modelFor('held', it); if (h) held.push(h); }
      if (it.art.attached) { const a = modelFor('attached', it); if (a) attached.push(a); }
    }
    return {
      grids, blink, held, attached, hides, ramps, appearance: look.app, mannequin,
      items: items.filter((i) => applied.has(i.slot) || held.some((h) => h.id === i.id) || attached.some((a) => a.id === i.id)).map(({ slot, id }) => ({ slot, id })),
    };
  }
  return { compose, clear() { boneCache.clear(); modelCache.clear(); identCache.clear(); baseCache.clear(); mannequinBase = null; warned.clear(); } };
}

export const composeGrids = ({ player, appearance, loadout, mannequin, ...opts }) => createComposer(opts).compose({ player, appearance, loadout, mannequin });
