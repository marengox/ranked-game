// Character appearance: the options every player can pick for free (hairstyle, colours, facial hair, eyewear, eyes,
// brows, skin, extras) and the curated palettes. Pure data plus validation, shared by the game and the server.
// OWNER (after the foundation): appearance-art worker, which draws every option and may add options/colours here.
// Never remove or rename an id once it ships (stored appearances refer to them).
//
// An appearance:
//   { v: 1, hair, hairColor, facial, eyewear, eyewearColor, eyes, eyeColor, brows, skin, extras: [] }
// Facial hair and brows take the hair colour. Equipment colours are not customizable (body and hair only).
// appearance-art: the hexes of eye 'brown' (#7a4a22), eye 'violet' (#4a3c94) and eyewear 'gold' (#d09c2a) were tuned to the original
// identities' irises and Cleo's glasses, so the three default looks stay as they were. Ids are unchanged. The voxel art for every
// option is in src/voxel/body/looks/ (identityGrids / baseGrids in src/voxel/body/).

export const APPEARANCE_VERSION = 1;

const opt = (id, name) => ({ id, name });
export const STYLES = Object.freeze({
  hair: [opt('spiky', 'Spiky'), opt('mop', 'Mop'), opt('bowl', 'Bowl cut'), opt('buzz', 'Buzz cut'), opt('side-part', 'Side part'), opt('long', 'Long'), opt('ponytail', 'Ponytail'), opt('curly', 'Curly'), opt('bun', 'Bun'), opt('mohawk', 'Mohawk'), opt('wavy', 'Wavy'), opt('bald', 'Bald')],
  facial: [opt('none', 'None'), opt('stubble', 'Stubble'), opt('goatee', 'Goatee'), opt('moustache', 'Moustache'), opt('short-beard', 'Short beard'), opt('full-beard', 'Full beard'), opt('chin-strap', 'Chin strap'), opt('handlebar', 'Handlebar')],
  eyewear: [opt('none', 'None'), opt('round', 'Round glasses'), opt('square', 'Square glasses'), opt('rectangle', 'Rectangle glasses'), opt('aviator', 'Aviators'), opt('sunglasses', 'Sunglasses'), opt('goggles', 'Goggles'), opt('monocle', 'Monocle')],
  eyes: [opt('round', 'Round'), opt('almond', 'Almond'), opt('wide', 'Wide'), opt('narrow', 'Narrow'), opt('sleepy', 'Sleepy'), opt('happy', 'Happy')],
  brows: [opt('straight', 'Straight'), opt('arched', 'Arched'), opt('thick', 'Thick'), opt('thin', 'Thin'), opt('angled', 'Angled'), opt('bushy', 'Bushy')],
  extras: [opt('freckles', 'Freckles'), opt('blush', 'Blush'), opt('beauty-mark', 'Beauty mark'), opt('scar-cheek', 'Cheek scar'), opt('scar-brow', 'Brow scar'), opt('earring-left', 'Earring (left)'), opt('earring-right', 'Earring (right)')],
});

const col = (id, name, hex) => ({ id, name, hex });
// 8-12 colours per feature, chosen to sit well with the game's palettes.
export const PALETTES = Object.freeze({
  hairColor: [col('black', 'Black', '#1f1a1c'), col('dark-brown', 'Dark brown', '#3b2618'), col('brown', 'Brown', '#6b4325'), col('auburn', 'Auburn', '#8a3a1f'), col('ginger', 'Ginger', '#e2622a'), col('strawberry', 'Strawberry blond', '#d9935a'), col('blond', 'Blond', '#f2d27a'), col('platinum', 'Platinum', '#efe6c8'), col('grey', 'Grey', '#9a98a0'), col('white', 'White', '#f2f0ea'), col('ink', 'Ink', '#463e5e'), col('teal', 'Teal', '#3fa6a0')],
  eyeColor: [col('brown', 'Brown', '#7a4a22'), col('dark', 'Dark', '#2a1a10'), col('hazel', 'Hazel', '#8a6a2a'), col('green', 'Green', '#3f7a3a'), col('blue', 'Blue', '#3a6ac0'), col('grey', 'Grey', '#7a8590'), col('amber', 'Amber', '#c0812a'), col('violet', 'Violet', '#4a3c94')],
  eyewearColor: [col('gold', 'Gold', '#d09c2a'), col('silver', 'Silver', '#cfd6e2'), col('black', 'Black', '#24202a'), col('tortoise', 'Tortoiseshell', '#7a4a22'), col('red', 'Red', '#c0403a'), col('blue', 'Blue', '#3a6ac0'), col('white', 'White', '#f2f0ea'), col('rose', 'Rose gold', '#e8a090')],
  skin: [col('s1', 'Tone 1', '#ffe0c8'), col('s2', 'Tone 2', '#f6caa4'), col('s3', 'Tone 3', '#f4bd8e'), col('s4', 'Tone 4', '#e0a77c'), col('s5', 'Tone 5', '#c98e62'), col('s6', 'Tone 6', '#b0784e'), col('s7', 'Tone 7', '#8f5e3c'), col('s8', 'Tone 8', '#71472c'), col('s9', 'Tone 9', '#57351f'), col('s10', 'Tone 10', '#3f2615')],
});

// Which field takes which list.
export const FIELDS = Object.freeze({
  hair: { kind: 'style', list: 'hair' }, hairColor: { kind: 'color', list: 'hairColor' },
  facial: { kind: 'style', list: 'facial' },
  eyewear: { kind: 'style', list: 'eyewear' }, eyewearColor: { kind: 'color', list: 'eyewearColor' },
  eyes: { kind: 'style', list: 'eyes' }, eyeColor: { kind: 'color', list: 'eyeColor' },
  brows: { kind: 'style', list: 'brows' },
  skin: { kind: 'color', list: 'skin' },
  extras: { kind: 'multi', list: 'extras' },
});

// Provisional starting looks (the current identities). The real ones, based on how the players look, come later.
export const DEFAULT_APPEARANCE = Object.freeze({
  ben: Object.freeze({ v: 1, hair: 'spiky', hairColor: 'ginger', facial: 'goatee', eyewear: 'none', eyewearColor: 'gold', eyes: 'round', eyeColor: 'brown', brows: 'straight', skin: 's3', extras: Object.freeze([]) }),
  cleo: Object.freeze({ v: 1, hair: 'mop', hairColor: 'ink', facial: 'none', eyewear: 'round', eyewearColor: 'gold', eyes: 'round', eyeColor: 'violet', brows: 'straight', skin: 's3', extras: Object.freeze([]) }),
  ada: Object.freeze({ v: 1, hair: 'bowl', hairColor: 'blond', facial: 'none', eyewear: 'none', eyewearColor: 'gold', eyes: 'round', eyeColor: 'blue', brows: 'straight', skin: 's3', extras: Object.freeze([]) }),
  dev: Object.freeze({ v: 1, hair: 'side-part', hairColor: 'black', facial: 'short-beard', eyewear: 'none', eyewearColor: 'gold', eyes: 'round', eyeColor: 'dark', brows: 'thick', skin: 's7', extras: Object.freeze([]) }),
});
// Any other player id (a company's own players) gets a look picked from the free options by a hash of the id: stable, varied,
// and theirs to change in the wardrobe.
const hashOf = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0; return h; };
export function derivedAppearance(player) {
  let h = hashOf(player);
  const pick = (list) => { const item = list[h % list.length]; h = (Math.floor(h / list.length) ^ hashOf(item.id)) >>> 0; return item.id; };
  return { v: 1, hair: pick(STYLES.hair.filter((o) => o.id !== 'bald')), hairColor: pick(PALETTES.hairColor), facial: 'none', eyewear: 'none', eyewearColor: 'gold', eyes: pick(STYLES.eyes), eyeColor: pick(PALETTES.eyeColor), brows: 'straight', skin: pick(PALETTES.skin), extras: [] };
}
export const defaultAppearance = (player) => structuredClone(DEFAULT_APPEARANCE[player] ?? derivedAppearance(player));

const listOf = (field) => (FIELDS[field].kind === 'color' ? PALETTES : STYLES)[FIELDS[field].list];
export const optionsFor = (field) => listOf(field);
export const colorHex = (field, id) => PALETTES[FIELDS[field].list]?.find((c) => c.id === id)?.hex ?? null;

// validateAppearance(input, base?) -> a complete, normalized appearance. Missing fields come from base (or the
// player's default); unknown fields are dropped; a bad value throws Error with .field.
export function validateAppearance(input, base = DEFAULT_APPEARANCE.ben) {
  if (!input || typeof input !== 'object') throw Object.assign(new Error('Appearance must be an object'), { field: null });
  const out = { v: APPEARANCE_VERSION };
  for (const [field, spec] of Object.entries(FIELDS)) {
    const value = input[field] ?? base[field];
    const ids = new Set(listOf(field).map((o) => o.id));
    if (spec.kind === 'multi') {
      if (!Array.isArray(value)) throw Object.assign(new Error(`${field} must be a list`), { field });
      const uniq = [...new Set(value)];
      for (const v of uniq) if (!ids.has(v)) throw Object.assign(new Error(`Unknown ${field} option "${v}"`), { field });
      out[field] = uniq;
    } else {
      if (!ids.has(value)) throw Object.assign(new Error(`Unknown ${field} option "${value}"`), { field });
      out[field] = value;
    }
  }
  return out;
}
// A stable key for caches (composer, portraits).
export const appearanceKey = (a) => Object.keys(FIELDS).map((f) => (Array.isArray(a[f]) ? [...a[f]].sort().join('+') : a[f])).join('|');
