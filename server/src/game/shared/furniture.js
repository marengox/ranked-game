// The home furniture catalog and the room styles. Pure data shared by the game and the server. Art lives in
// src/home/art/furniture/<id>.js (one module per id). All furniture is free for now.
// OWNER (after the foundation): the home furniture art workers may adjust names, footprints and add pieces;
// never rename or remove an id once it ships (saved homes refer to them).
//
// mount: 'floor' (stands on the floor, blocks walking unless walkable), 'rug' (lies on the floor under other things,
//        walkable), 'wall' (hangs on a wall: footprint [w, h] along the wall, at a height in cells).
// footprint: [w, d] in grid cells (1 cell = 1 world unit) for floor and rug; [w, h] for wall pieces.
// seat: the character can sit on it (sit clip). special: 'guestbook' (one per home, opens the guestbook).
const f = (id, name, category, mount, footprint, extra = {}) => ({ id, name, category, mount, footprint, ...extra });

export const FURNITURE = Object.freeze([
  // seating
  f('wooden-chair', 'Wooden chair', 'seating', 'floor', [1, 1], { seat: true }),
  f('armchair', 'Armchair', 'seating', 'floor', [1, 1], { seat: true }),
  f('sofa', 'Sofa', 'seating', 'floor', [2, 1], { seat: true }),
  f('stool', 'Stool', 'seating', 'floor', [1, 1], { seat: true }),
  f('bench', 'Bench', 'seating', 'floor', [2, 1], { seat: true }),
  // tables
  f('dining-table', 'Dining table', 'tables', 'floor', [2, 1]),
  f('round-table', 'Round table', 'tables', 'floor', [1, 1]),
  f('desk', 'Desk', 'tables', 'floor', [2, 1]),
  f('side-table', 'Side table', 'tables', 'floor', [1, 1]),
  f('coffee-table', 'Coffee table', 'tables', 'floor', [2, 1]),
  // beds and storage
  f('single-bed', 'Bed', 'storage', 'floor', [1, 2]),
  f('chest', 'Chest', 'storage', 'floor', [1, 1]),
  f('wardrobe-cabinet', 'Wardrobe', 'storage', 'floor', [1, 1]),
  f('bookshelf', 'Bookshelf', 'storage', 'floor', [1, 1]),
  f('dresser', 'Dresser', 'storage', 'floor', [2, 1]),
  // lighting
  f('floor-lamp', 'Floor lamp', 'lighting', 'floor', [1, 1], { light: true }),
  f('candle-stand', 'Candle stand', 'lighting', 'floor', [1, 1], { light: true }),
  f('lantern', 'Lantern', 'lighting', 'floor', [1, 1], { light: true }),
  f('wall-sconce', 'Wall sconce', 'lighting', 'wall', [1, 1], { light: true }),
  // plants
  f('potted-plant', 'Potted plant', 'plants', 'floor', [1, 1]),
  f('potted-tree', 'Potted tree', 'plants', 'floor', [1, 1]),
  f('flower-box', 'Flower box', 'plants', 'wall', [1, 1]),
  // rugs
  f('rug-round', 'Round rug', 'rugs', 'rug', [2, 2]),
  f('rug-long', 'Long rug', 'rugs', 'rug', [3, 1]),
  // wall decor
  f('painting', 'Painting', 'decor', 'wall', [1, 1]),
  f('banner', 'Banner', 'decor', 'wall', [1, 2]),
  f('mirror', 'Mirror', 'decor', 'wall', [1, 1]),
  f('wall-shelf', 'Wall shelf', 'decor', 'wall', [2, 1]),
  f('window', 'Window', 'decor', 'wall', [1, 1]),
  f('wall-clock', 'Wall clock', 'decor', 'wall', [1, 1]),
  // features
  f('fireplace', 'Fireplace', 'features', 'floor', [2, 1], { light: true, againstWall: true }),
  f('training-dummy', 'Training dummy', 'features', 'floor', [1, 1]),
  f('guestbook-lectern', 'Guestbook', 'features', 'floor', [1, 1], { special: 'guestbook' }),
  // hall-only props & tabletop games (excluded from private player Homes)
  f('poker-table', 'Poker table', 'tables', 'floor', [2, 2], { hallOnly: true, game: 'poker' }),
  f('chess-table', 'Chess table', 'tables', 'floor', [1, 1], { hallOnly: true, game: 'chess' }),
  f('checkers-table', 'Checkers table', 'tables', 'floor', [1, 1], { hallOnly: true, game: 'checkers' }),
  f('dice-table', 'Liar\'s Dice table', 'tables', 'floor', [2, 2], { hallOnly: true, game: 'liars-dice' }),
  f('bar-counter', 'Bar counter', 'features', 'floor', [3, 1], { hallOnly: true }),
  f('bar-back', 'Bar back', 'features', 'floor', [3, 1], { hallOnly: true, againstWall: true }),
  f('grand-hearth', 'Grand hearth', 'features', 'floor', [3, 1], { hallOnly: true, light: true, againstWall: true }),
  f('map-table', 'Map table', 'tables', 'floor', [2, 2], { hallOnly: true }),
  f('guild-crest-banner', 'Guild crest banner', 'decor', 'wall', [1, 2], { hallOnly: true }),
]);
export const furnitureById = (id) => FURNITURE.find((x) => x.id === id) ?? null;

export const FLOOR_STYLES = Object.freeze([
  { id: 'oak-planks', name: 'Oak planks' }, { id: 'birch-parquet', name: 'Birch parquet' }, { id: 'stone-tiles', name: 'Stone tiles' },
  { id: 'checker-marble', name: 'Checker marble' }, { id: 'plum-carpet', name: 'Plum carpet' }, { id: 'straw', name: 'Straw' },
]);
export const WALL_STYLES = Object.freeze([
  { id: 'plaster', name: 'Plaster' }, { id: 'stone', name: 'Stone' }, { id: 'wood-panel', name: 'Wood panel' },
  { id: 'brick', name: 'Brick' }, { id: 'striped-paper', name: 'Striped wallpaper' }, { id: 'logs', name: 'Logs' },
]);
