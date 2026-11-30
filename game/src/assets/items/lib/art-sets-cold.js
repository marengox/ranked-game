// Palettes of the two cold-season Rare sets, Gravelight (haunted) and Rimeguard (glacier): the inventory icons and the voxel
// items (src/voxel/items/lib/vox-art-sets-cold.js) share them. Not an item (the registry only reads top-level files of items/).

// ---- Gravelight: moth-grey wool, violet-dark lining, lantern-yellow thread. [highlight, base, mid, shadow, outline]
export const GRAVE = Object.freeze({
  moth: ['#d8d5e0', '#aaa8ba', '#88869c', '#666479', '#1f1e2e'],
  mothD: ['#7a7496', '#524e6e', '#403c5a', '#2f2b46', '#0b0a16'],
  lining: ['#e0a04c', '#9a6436', '#6e4430', '#46282c', '#160c10'], // the amber inside a candle-lit hood
  gboot: ['#6b6584', '#454160', '#363250', '#27243a', '#0a0910'],
  thread: ['#fff8d0', '#ffd04a', '#f0a020', '#b06008', '#301604'],
});
export const THREAD = Object.freeze({ hi: '#fff8d0', lit: '#ffd04a', warm: '#f0a020', deep: '#b06008' });

// ---- Rimeguard: ice-blue mail and steel, white fur, frost. 
export const RIME = Object.freeze({
  mail: ['#9cc8e8', '#5f93c4', '#4a78a8', '#365a86', '#0c1c38'],
  steel: ['#e8f4ff', '#a9c8e4', '#7ea0c6', '#587ca4', '#14243e'],
  plate: ['#ffffff', '#d4ecfa', '#a4c8e4', '#6f98c0', '#16284a'],
  fur: ['#ffffff', '#f2f8ff', '#d2e2f4', '#a4bcdc', '#1c2a44'],
  quilt: ['#9aa8c8', '#6a78a0', '#556288', '#414c6e', '#0c101e'],
  strap: ['#a8764a', '#7a4e30', '#5e3c24', '#40281a', '#1e120c'],
  frost: ['#ffffff', '#b8f2ff', '#68d0f0', '#3a96cc', '#0c2a50'],
});

// The Gravelight moth, embroidered in lantern-yellow thread, 7 x 6: dark body and antennae (a, d), upper wings (y) with a dark eye spot (e),
// lower wings (w). The coat icon wears it on the chest.
export const MOTH_ROWS = Object.freeze(['.a.d.a.', 'yyydyyy', 'yeydyey', 'yyydyyy', '.wwdww.', '..wdw..']);
