// The item catalog: equipment slots, rarities, and every item with the reward that grants it.
// Pure data, shared by the game and (later) the backend, so both agree on item ids. Art for an item lives
// in src/assets/items/<item id>.js (icon, aura) and src/voxel/items/<item id>.js (the model); this file never imports art.
//
// Rewards are fixed items, never random. Nothing is granted for participation or for losing. A player owns an
// item at most once. Rewards count from launch day only (see GAME_LAUNCH_WEEK in src/game/rewards.js).

export const SLOTS = Object.freeze([
  { id: 'head', name: 'Head' },
  { id: 'hair', name: 'Hair' }, // default: the player's own hair (identity, not an item). No hair items yet.
  { id: 'face', name: 'Face' },
  { id: 'torso', name: 'Torso' },
  { id: 'belt', name: 'Belt' },
  { id: 'legs', name: 'Legs' },
  { id: 'feet', name: 'Feet' },
  { id: 'mainHand', name: 'Main hand' },
  { id: 'offHand', name: 'Off hand' },
  { id: 'back', name: 'Back' },
  { id: 'aura', name: 'Aura' }, // drawn as a 3D effect around the character, not a sprite layer
]);
export const SLOT_IDS = SLOTS.map((s) => s.id);

// Stats are part of the schema but have no effect yet: the backend will decide and apply them (raid damage,
// LP bonus). The UI may show them, marked inactive.
export const STATS_ACTIVE = false;
export const RARITIES = Object.freeze([
  { id: 'common', name: 'Common', color: '#9d9d9d', stats: { raidDamage: 0, lpBonus: 0 } },
  { id: 'uncommon', name: 'Uncommon', color: '#3fc84a', stats: { raidDamage: 1, lpBonus: 0 } },
  { id: 'rare', name: 'Rare', color: '#3b8cff', stats: { raidDamage: 2, lpBonus: 0 } },
  { id: 'epic', name: 'Epic', color: '#b05cff', stats: { raidDamage: 3, lpBonus: 0 } },
  { id: 'legendary', name: 'Legendary', color: '#ff9a1f', stats: { raidDamage: 5, lpBonus: 0 } },
]);
export const rarityOf = (id) => RARITIES.find((r) => r.id === id);

// source.kind:
//   default  every player owns it from the start (the rags)
//   rank     first promotion ever (since launch) into the rank named source.rank ('Iron' .. 'Challenger'; Wood is the
//            starting rank and has no item). LP resets each season, so a rank is granted once, not every season; a
//            promotion that skips ranks grants every skipped rank's item too
//   weekly   placing 1st in a closed week (most LP at its close; ties all win) during a
//            season of source.theme: the n-th win that season grants the piece with order n (1..4); more wins
//            grant nothing new
//   boss     the team beats source.boss, the month's raid boss (all of that month's Dashboard goals beaten): every player gets it
//   season   highest LP at the last close of a season of source.theme (ties all win)
const item = (id, name, slot, rarity, source, flavor, extra = {}) => ({ id, name, slot, rarity, source, flavor, stats: { ...rarityOf(rarity).stats }, ...extra });
const set = (theme, setName, pieces) => pieces.map(([id, name, slot, flavor], i) => item(id, name, slot, 'rare', { kind: 'weekly', theme, order: i + 1 }, flavor, { set: setName }));

export const ITEMS = Object.freeze([
  // ---- defaults: rags ----
  item('rag-tunic', 'Patched Tunic', 'torso', 'common', { kind: 'default' }, 'More patch than tunic.'),
  item('rag-trousers', 'Rope-tied Trousers', 'legs', 'common', { kind: 'default' }, 'Held up by hope and a knot.'),
  item('rag-footwraps', 'Footwraps', 'feet', 'common', { kind: 'default' }, 'Strips of sackcloth. They used to be a flour bag.'),
  item('rag-rope-belt', 'Frayed Rope', 'belt', 'common', { kind: 'default' }, 'It is a belt in the way a stick is a sword.'),
  item('rag-stick', 'Walking Stick', 'mainHand', 'common', { kind: 'default' }, 'Found it. Kept it.'),

  // ---- rank: first promotion into a rank ----
  item('riveted-vest', 'Riveted Iron Vest', 'torso', 'uncommon', { kind: 'rank', rank: 'Iron' }, "Plain iron plates on leather. Proof you're past the wood."),
  item('bronze-buckle', 'Bronze Buckle', 'belt', 'uncommon', { kind: 'rank', rank: 'Bronze' }, 'Proof you are no longer made of iron.'),
  item('silver-greaves', 'Silver Greaves', 'feet', 'uncommon', { kind: 'rank', rank: 'Silver' }, 'They chime when you walk into a meeting.'),
  item('gilded-aegis', 'Gilded Aegis', 'offHand', 'rare', { kind: 'rank', rank: 'Gold' }, 'A round gold shield. Reflects merge conflicts.'),
  item('platinum-tassets', 'Platinum Tassets', 'legs', 'rare', { kind: 'rank', rank: 'Platinum' }, 'Plated thigh guards with a pale sheen.'),
  item('diamond-circlet', 'Diamond Circlet', 'head', 'epic', { kind: 'rank', rank: 'Diamond' }, 'A thin band with one blue-white stone that never stops glinting.'),
  item('challenger-radiance', "Challenger's Radiance", 'aura', 'legendary', { kind: 'rank', rank: 'Challenger' }, 'Red-gold light that rises off you like heat.'),

  // ---- weekly 1st place: one 4-piece set per season theme, granted in order ----
  ...set('haunted', 'Gravelight', [
    ['gravelight-hood', 'Gravelight Hood', 'head', 'A deep hood lit from inside by a candle that never burns down.'],
    ['gravelight-coat', 'Gravelight Coat', 'torso', 'Long and moth-grey, stitched with lantern-yellow thread.'],
    ['gravelight-breeches', 'Gravelight Breeches', 'legs', 'Cold to the touch, warm to wear.'],
    ['gravelight-boots', 'Gravelight Boots', 'feet', 'They leave no footprints on the tower stairs.'],
  ]),
  ...set('glacier', 'Rimeguard', [
    ['rimeguard-helm', 'Rimeguard Helm', 'head', 'Fur-lined steel with frost that never melts.'],
    ['rimeguard-hauberk', 'Rimeguard Hauberk', 'torso', 'Ice-blue mail under a white fur mantle.'],
    ['rimeguard-leggings', 'Rimeguard Leggings', 'legs', 'Quilted, belted, and absolutely not drafty.'],
    ['rimeguard-sabatons', 'Rimeguard Sabatons', 'feet', 'Spiked soles for the summit path.'],
  ]),
  ...set('meadow', 'Wildbloom', [
    ['wildbloom-wreath', 'Wildbloom Wreath', 'head', 'Fresh flowers every morning. Nobody knows who weaves it.'],
    ['wildbloom-vest', 'Wildbloom Vest', 'torso', 'Leaf-green, embroidered with clover.'],
    ['wildbloom-trousers', 'Wildbloom Trousers', 'legs', 'Grass stains are part of the pattern.'],
    ['wildbloom-sandals', 'Wildbloom Sandals', 'feet', 'Woven reeds. Small flowers sprout where you stand.'],
  ]),
  ...set('volcano', 'Emberforged', [
    ['emberforged-helm', 'Emberforged Helm', 'head', 'Black iron with a glowing visor slit.'],
    ['emberforged-cuirass', 'Emberforged Cuirass', 'torso', 'Cracked obsidian plates with lava in the seams.'],
    ['emberforged-tassets', 'Emberforged Tassets', 'legs', 'Still warm from the forge. Always.'],
    ['emberforged-boots', 'Emberforged Boots', 'feet', 'Walk on embers. Leave embers.'],
  ]),

  // ---- monthly raid boss drops: every player, when the team wins ----
  item('lich-phylactery', "Lich's Phylactery", 'offHand', 'epic', { kind: 'boss', boss: 'lich' }, 'A green-glowing jar. Something inside is still counting.'),
  item('gatekeeper-keyblade', "Gatekeeper's Keyblade", 'mainHand', 'epic', { kind: 'boss', boss: 'gatekeeper' }, 'A sword with a key for a blade. Every door opens. Eventually.'),
  item('echo-shroud', 'Shroud of Echoes', 'back', 'epic', { kind: 'boss', boss: 'echo' }, 'A ghostly cape. Its hem ripples like a sound wave.'),
  item('colossus-maul', 'Colossus Maul', 'mainHand', 'epic', { kind: 'boss', boss: 'colossus' }, 'A chunk of the Colossus on a frozen handle.'),
  item('sphinx-mask', "Riddler's Mask", 'face', 'epic', { kind: 'boss', boss: 'sphinx' }, 'Gold and lapis. It asks better questions than you do.'),
  item('hydra-girdle', 'Hydrascale Girdle', 'belt', 'epic', { kind: 'boss', boss: 'hydra' }, 'Cut one scale, two grow back.'),
  item('kraken-trident', 'Tidecaller Trident', 'mainHand', 'epic', { kind: 'boss', boss: 'kraken' }, 'Coral-crusted tines. Smells faintly of low tide.'),
  item('void-cowl', 'Cowl of the Void', 'head', 'epic', { kind: 'boss', boss: 'void' }, 'Where your face should be, a field of tiny stars.'),
  item('warden-bulwark', "Warden's Bulwark", 'offHand', 'epic', { kind: 'boss', boss: 'warden' }, 'A tower shield bound in living vines.'),
  item('fallen-crown', 'Crown of the Fallen King', 'head', 'epic', { kind: 'boss', boss: 'crown' }, 'Heavy, cracked, and still very much a crown.'),
  item('dragonwing-cloak', 'Dragonwing Cloak', 'back', 'epic', { kind: 'boss', boss: 'dragon' }, 'Scaled leather wings that flex when you breathe.'),
  item('phoenix-plume', 'Phoenix Plume', 'aura', 'epic', { kind: 'boss', boss: 'phoenix' }, 'Embers that drift upward and turn into feathers.'),

  // ---- season winner: one legendary per season theme ----
  item('soulreaper', 'Soulreaper', 'mainHand', 'legendary', { kind: 'season', theme: 'haunted' }, 'A scythe of pale bone. Its edge is a sliver of moonlight.'),
  item('winters-heart', "Winter's Heart", 'mainHand', 'legendary', { kind: 'season', theme: 'glacier' }, 'A staff crowned with a heart of living ice.'),
  item('verdant-wings', 'Verdant Wings', 'back', 'legendary', { kind: 'season', theme: 'meadow' }, 'Leaf-veined wings that catch the light like stained glass.'),
  item('mountain-heart', 'Heart of the Mountain', 'aura', 'legendary', { kind: 'season', theme: 'volcano' }, 'Molten rock orbits you, slow and very hot.'),
]);

export const itemById = (id) => ITEMS.find((i) => i.id === id) ?? null;
export const DEFAULT_ITEMS = ITEMS.filter((i) => i.source.kind === 'default');
// The loadout a player starts with: every default item in its slot, other slots empty (null).
export const defaultLoadout = () => Object.fromEntries(SLOT_IDS.map((slot) => [slot, DEFAULT_ITEMS.find((i) => i.slot === slot)?.id ?? null]));
