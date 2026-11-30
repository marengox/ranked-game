// Appearance editor, pure helpers (no DOM, runs in node): which controls go in which group, labels, immutable edits,
// the diff against the saved look, Randomize, a read-only description, and the local fallback for saving (until
// game.setAppearance is there, or when it is not). The views (appearance-tab.js, wardrobe.js) only format what these return.
//
// The controls are derived from src/game/appearance.js (FIELDS, STYLES, PALETTES): a new option or colour shows up on its
// own. A new FIELD that GROUPS does not name lands in a trailing "More" group, so it is never lost (the test says so).
import { FIELDS, PALETTES, STYLES, DEFAULT_APPEARANCE, defaultAppearance, validateAppearance, appearanceKey, optionsFor } from '../../game/appearance.js';

export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

// ---- groups and labels ----
// The editor shows one group at a time, so every group fits the pane without scrolling.
export const GROUPS = Object.freeze([
  { id: 'hair', name: 'Hair', fields: ['hair', 'hairColor'], focus: 'hair' },
  { id: 'eyes', name: 'Eyes and brows', fields: ['eyes', 'eyeColor', 'brows'], focus: 'face', layout: 'two' },
  { id: 'facial', name: 'Facial hair', fields: ['facial'], focus: 'face', note: 'Takes the hair colour.' },
  { id: 'eyewear', name: 'Eyewear', fields: ['eyewear', 'eyewearColor'], focus: 'face' },
  { id: 'skin', name: 'Skin', fields: ['skin'], focus: 'body' },
  { id: 'extras', name: 'Extras', fields: ['extras'], focus: 'face' },
]);
// Brows take the hair colour as well; said where the brows are picked.
export const FIELD_NOTES = Object.freeze({ brows: 'Take the hair colour.' });
export const FIELD_LABELS = Object.freeze({
  hair: 'Hairstyle', hairColor: 'Hair colour', facial: 'Facial hair', eyewear: 'Glasses', eyewearColor: 'Frame colour',
  eyes: 'Eye shape', eyeColor: 'Eye colour', brows: 'Brows', skin: 'Skin tone', extras: 'Extras',
});
export const fieldLabel = (field) => FIELD_LABELS[field] ?? cap(field.replace(/([A-Z])/g, ' $1').toLowerCase());

// The groups to show: GROUPS (only fields that still exist) plus a "More" group for fields no group names.
export function groupsFor(fields = FIELDS) {
  const named = new Set(GROUPS.flatMap((g) => g.fields));
  const groups = GROUPS.map((g) => ({ ...g, fields: g.fields.filter((f) => f in fields) })).filter((g) => g.fields.length);
  const rest = Object.keys(fields).filter((f) => !named.has(f));
  return rest.length ? [...groups, { id: 'more', name: 'More', fields: rest, focus: 'body' }] : groups;
}
export const kindOf = (field) => FIELDS[field]?.kind;
export const optionName = (field, id) => optionsFor(field).find((o) => o.id === id)?.name ?? String(id);

// ---- edits (never mutate) ----
export const complete = (a, player) => validateAppearance(a ?? {}, defaultAppearance(player));
export function withField(a, field, value) {
  if (!(field in FIELDS)) throw new Error(`Unknown appearance field "${field}"`);
  return validateAppearance({ ...a, [field]: value }, a);
}
export function toggleExtra(a, id, on) {
  const has = a.extras.includes(id), want = on ?? !has;
  const extras = want ? (has ? a.extras : [...a.extras, id]) : a.extras.filter((e) => e !== id);
  return withField(a, 'extras', extras);
}
export const isChosen = (a, field, id) => (kindOf(field) === 'multi' ? a[field].includes(id) : a[field] === id);

// ---- diff ----
export const sameLook = (a, b) => appearanceKey(a) === appearanceKey(b);
export const isDirty = (draft, saved) => !sameLook(draft, saved);
export function changedFields(draft, saved) {
  const norm = (v) => (Array.isArray(v) ? [...v].sort().join('+') : v);
  return Object.keys(FIELDS).filter((f) => norm(draft[f]) !== norm(saved[f] ?? (Array.isArray(draft[f]) ? [] : undefined)));
}

// ---- randomize ----
// Weights keep a roll from being mostly bald, bearded and bespectacled: [option id, weight]; the rest weigh 1.
const WEIGHTS = { hair: { bald: 0.3 }, facial: { none: 3 }, eyewear: { none: 4 } };
const EXTRA_ODDS = 0.18;
// randomAppearance(rng, base) -> a valid appearance different from base (rng: () => [0, 1), default Math.random).
export function randomAppearance(rng = Math.random, base = DEFAULT_APPEARANCE.ben) {
  const pickWeighted = (field) => {
    const list = optionsFor(field), w = WEIGHTS[field] ?? {};
    const weights = list.map((o) => w[o.id] ?? 1), total = weights.reduce((x, y) => x + y, 0);
    let r = rng() * total;
    for (let i = 0; i < list.length; i++) { r -= weights[i]; if (r < 0) return list[i].id; }
    return list[list.length - 1].id;
  };
  for (let attempt = 0; attempt < 8; attempt++) {
    const out = {};
    for (const [field, spec] of Object.entries(FIELDS)) {
      out[field] = spec.kind === 'multi' ? optionsFor(field).map((o) => o.id).filter(() => rng() < EXTRA_ODDS) : pickWeighted(field);
    }
    const a = validateAppearance(out, base);
    if (!sameLook(a, base)) return a;
  }
  return validateAppearance({ ...base, skin: PALETTES.skin.find((c) => c.id !== base.skin).id }, base);
}
// A small seeded rng (mulberry32), for tests and for repeatable previews.
export function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- read-only description (another player's look) ----
// [{ field, label, text, hex }]: a line per field (no frame colour without glasses); hex is the colour of a colour field.
export function describe(a) {
  return Object.keys(FIELDS).filter((f) => !(f === 'eyewearColor' && a.eyewear === 'none')).map((field) => {
    const spec = FIELDS[field];
    if (spec.kind === 'multi') {
      const names = a[field].map((id) => optionName(field, id));
      return { field, label: fieldLabel(field), text: names.length ? names.join(', ') : 'None', hex: null };
    }
    const hex = spec.kind === 'color' ? PALETTES[spec.list].find((c) => c.id === a[field])?.hex ?? null : null;
    return { field, label: fieldLabel(field), text: optionName(field, a[field]), hex };
  });
}
// The legible ink for text on a swatch of this colour.
export function inkOn(hex) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55 ? '#14101c' : '#ffffff';
}

// ---- saving ----
// What a player's saved look is: game.appearances[id] when the game has it, else the local fallback, else the default.
export const FALLBACK_PREFIX = 'ranked-game:v1:appearance:';
export function readFallback(storage, scope, player) {
  try { const raw = storage?.getItem?.(`${FALLBACK_PREFIX}${scope}:${player}`); return raw ? complete(JSON.parse(raw), player) : null; } catch { return null; }
}
export function writeFallback(storage, scope, player, a) {
  try { storage?.setItem?.(`${FALLBACK_PREFIX}${scope}:${player}`, JSON.stringify(a)); } catch { /* full or blocked: carry on in memory */ }
}
const browserStorage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const memory = new Map(); // the fallback's look for this page when storage is blocked
export function savedAppearance(game, player, { storage = browserStorage(), scope = 'live' } = {}) {
  const fromGame = game?.appearances?.[player];
  if (fromGame) return complete(fromGame, player);
  return memory.get(`${scope}:${player}`) ?? readFallback(storage, scope, player) ?? defaultAppearance(player);
}
// saveAppearance(game, player, a) -> Promise<appearance saved>. Uses game.setAppearance; where the game does not have it yet,
// the look is kept locally (and nowhere else shows it). A refused look rejects with the server's message.
export async function saveAppearance(game, player, a, { storage = browserStorage(), scope = 'live' } = {}) {
  const valid = complete(a, player);
  if (typeof game?.setAppearance === 'function') {
    const out = await game.setAppearance(valid);
    return out && typeof out === 'object' && out.hair ? complete(out, player) : valid;
  }
  memory.set(`${scope}:${player}`, valid);
  writeFallback(storage, scope, player, valid);
  return valid;
}

export { STYLES, PALETTES };
