// Shared village halls (Tavern, Guild Hall, Library): multi-level v:1 interior documents,
// table metadata, and authoritative seat anchors. Pure, mirrored in game/src/game/halls.js.
import { HOME_VERSION } from './home.js';
import { seatsOf } from './home-layout.js';

export const HALL_CAPACITY = 48;

export const GUILD_TROPHY_SLOTS = Object.freeze([
  Object.freeze([6, 0]),
  Object.freeze([8, 0]),
  Object.freeze([10, 0]),
  Object.freeze([12, 0]),
]);

const HALL_INFO = Object.freeze({
  tavern: Object.freeze({ name: 'The Amber Bell', subtitle: 'Tavern & Parlor', levels: 2 }),
  guild: Object.freeze({ name: 'Swallow Guild Hall', subtitle: 'Hall of Champions', levels: 2 }),
  library: Object.freeze({ name: 'The Map Room', subtitle: 'Library & Study', levels: 2 }),
});

const GAME_REF = Object.freeze({
  poker: 'poker-table',
  chess: 'chess-table',
  checkers: 'checkers-table',
  'liars-dice': 'dice-table',
});

// Same centred hip anchors (32 voxels per cell) as server/src/game/home-seats.js
// so server presence and client seating agree on every cushion.
const cushion = (x, z) => ({ at: [x, 17, z], facing: 0 });
const SEAT_ANCHORS = new Map([
  ['wooden-chair', cushion(0, 2)],
  ['armchair', cushion(0, 4)],
  ['stool', cushion(0, 0)],
  ['sofa', [cushion(-11, 4), cushion(11, 4)]],
  ['bench', [cushion(-12, 0), cushion(12, 0)]],
]);

export function hallKindOf(venueId) {
  if (typeof venueId !== 'string') return null;
  if (venueId === 'guild' || venueId === 'library') return venueId;
  if (/^tavern(?:-[1-9]\d*)?$/.test(venueId)) return 'tavern';
  return null;
}

const room = (id, name, level, origin, size, floor, walls, openings = []) => ({
  id, kind: 'room', name, level, origin, size, style: { floor, walls }, openings,
});

const furn = (uid, ref, space, at, rot = 0, extra = {}) => ({
  uid, kind: 'furniture', ref, space, at, rot, ...extra,
});

const wallFurn = (uid, ref, space, wall, along, y = 1, extra = {}) => ({
  uid, kind: 'furniture', ref, space, at: [along, 0], rot: 0, wall, y, ...extra,
});

// Build a game table plus its surrounding chairs with linked tableId, seatIndex, and seatKeys.
function gameTable(venueId, { shortId, game, label, space, at, rot = 0, chairRef = 'wooden-chair', seats }) {
  const tableId = `${venueId}:${shortId}`;
  const uid = `tbl-${shortId}`;
  const chairObjs = seats.map(([cx, cz, crot], seatIndex) => furn(
    `${uid}-s${seatIndex}`,
    chairRef,
    space,
    [cx, cz],
    crot,
    { data: { tableId, seatIndex, game } },
  ));
  const seatKeys = chairObjs.map((c) => `${c.uid}#0`);
  const tableObj = furn(uid, GAME_REF[game], space, at, rot, {
    data: { tableId, game, label, maxSeats: seats.length, seatKeys },
  });
  return [tableObj, ...chairObjs];
}

// 6 seats clockwise around a [2, 2] table at [tx, tz].
const sixSeats = (tx, tz) => [
  [tx, tz - 1, 0],
  [tx + 1, tz - 1, 0],
  [tx + 2, tz, 3],
  [tx + 1, tz + 2, 2],
  [tx, tz + 2, 2],
  [tx - 1, tz + 1, 1],
];

// 4 seats clockwise around a [2, 2] table at [tx, tz].
const fourSeats = (tx, tz) => [
  [tx, tz - 1, 0],
  [tx + 2, tz, 3],
  [tx + 1, tz + 2, 2],
  [tx - 1, tz + 1, 1],
];

// 2 seats facing each other across a [1, 1] table at [tx, tz].
const twoSeatsEW = (tx, tz) => [
  [tx - 1, tz, 1],
  [tx + 1, tz, 3],
];

function buildTavern(venueId) {
  const spaces = [
    room('ground', 'Taproom', 0, [0, 0], [16, 12], 'oak-planks', 'wood-panel', [
      { wall: 's', at: 7, width: 2, kind: 'door', to: null },
      { wall: 's', at: 2, width: 2, kind: 'window', to: null },
      { wall: 's', at: 12, width: 2, kind: 'window', to: null },
    ]),
    room('balcony', 'Upstairs Balcony', 1, [0, 0], [16, 6], 'oak-planks', 'wood-panel', [
      { wall: 'n', at: 4, width: 2, kind: 'window', to: null },
      { wall: 'n', at: 10, width: 2, kind: 'window', to: null },
    ]),
  ];
  const stairs = [
    {
      kind: 'spiral',
      rot: 0,
      from: { space: 'ground', level: 0, x: 14, z: 2 },
      to: { space: 'balcony', level: 1, x: 14, z: 2 },
    },
  ];
  const objects = [
    // Ground floor bar, hearth, lighting & rugs
    furn('bar-back', 'bar-back', 'ground', [1, 0], 0),
    furn('bar-counter', 'bar-counter', 'ground', [1, 2], 0),
    furn('bar-stool-0', 'stool', 'ground', [1, 3], 2),
    furn('bar-stool-1', 'stool', 'ground', [2, 3], 2),
    furn('bar-stool-2', 'stool', 'ground', [3, 3], 2),
    furn('hearth', 'grand-hearth', 'ground', [6, 0], 0),
    furn('lantern-nw', 'lantern', 'ground', [0, 0], 0),
    furn('lantern-ne', 'lantern', 'ground', [15, 0], 0),
    furn('lantern-sw', 'lantern', 'ground', [0, 10], 0),
    furn('lantern-se', 'lantern', 'ground', [15, 10], 0),
    furn('rug-hearth', 'rug-long', 'ground', [6, 1], 0),
    furn('rug-entry', 'rug-long', 'ground', [6, 9], 0),
    furn('rug-poker-1', 'rug-round', 'ground', [2, 6], 0),
    furn('rug-poker-2', 'rug-round', 'ground', [12, 6], 0),
    wallFurn('sconce-n1', 'wall-sconce', 'ground', 'n', 4, 1),
    wallFurn('sconce-n2', 'wall-sconce', 'ground', 'n', 10, 1),
    wallFurn('painting-n1', 'painting', 'ground', 'n', 12, 1),
    wallFurn('sconce-w1', 'wall-sconce', 'ground', 'w', 4, 1),
    wallFurn('banner-w1', 'banner', 'ground', 'w', 6, 1),
    wallFurn('sconce-w2', 'wall-sconce', 'ground', 'w', 8, 1),
    wallFurn('sconce-e1', 'wall-sconce', 'ground', 'e', 5, 1),
    wallFurn('sconce-e2', 'wall-sconce', 'ground', 'e', 9, 1),

    // Ground floor game tables: 2 Poker, 1 Liar's Dice, 1 Checkers
    ...gameTable(venueId, {
      shortId: 'poker-1', game: 'poker', label: 'Taproom Poker I',
      space: 'ground', at: [2, 6], seats: sixSeats(2, 6),
    }),
    ...gameTable(venueId, {
      shortId: 'poker-2', game: 'poker', label: 'Taproom Poker II',
      space: 'ground', at: [12, 6], seats: sixSeats(12, 6),
    }),
    ...gameTable(venueId, {
      shortId: 'dice-1', game: 'liars-dice', label: 'Hearthside Liar\'s Dice',
      space: 'ground', at: [7, 5], chairRef: 'stool', seats: fourSeats(7, 5),
    }),
    ...gameTable(venueId, {
      shortId: 'checkers-1', game: 'checkers', label: 'Fireside Checkers',
      space: 'ground', at: [10, 2], seats: twoSeatsEW(10, 2),
    }),

    // Upstairs balcony: 1 Poker, 1 Chess, cozy seating & lanterns
    ...gameTable(venueId, {
      shortId: 'poker-3', game: 'poker', label: 'Balcony High-Stakes Poker',
      space: 'balcony', at: [3, 2], seats: sixSeats(3, 2),
    }),
    ...gameTable(venueId, {
      shortId: 'chess-1', game: 'chess', label: 'Balcony Chess',
      space: 'balcony', at: [9, 2], seats: twoSeatsEW(9, 2),
    }),
    furn('balcony-armchair-1', 'armchair', 'balcony', [0, 4], 1),
    furn('balcony-armchair-2', 'armchair', 'balcony', [1, 5], 2),
    furn('balcony-lantern-w', 'lantern', 'balcony', [0, 1], 0),
    furn('balcony-lamp-e', 'floor-lamp', 'balcony', [12, 0], 0),
    furn('balcony-plant-ne', 'potted-plant', 'balcony', [15, 0], 0),
    furn('balcony-rug-poker', 'rug-round', 'balcony', [3, 2], 0),
    furn('balcony-rug-east', 'rug-long', 'balcony', [8, 4], 0),
    wallFurn('balcony-sconce-1', 'wall-sconce', 'balcony', 'n', 2, 1),
    wallFurn('balcony-sconce-2', 'wall-sconce', 'balcony', 'n', 7, 1),
    wallFurn('balcony-sconce-3', 'wall-sconce', 'balcony', 'n', 13, 1),
    wallFurn('balcony-painting-w', 'painting', 'balcony', 'w', 2, 1),
  ];
  return { v: HOME_VERSION, spaces, objects, stairs };
}

function buildGuild(venueId) {
  const spaces = [
    room('ground', 'Great Hall', 0, [0, 0], [18, 14], 'stone-tiles', 'stone', [
      { wall: 's', at: 8, width: 2, kind: 'door', to: null },
      { wall: 'w', at: 4, width: 2, kind: 'window', to: null },
      { wall: 'w', at: 9, width: 2, kind: 'window', to: null },
      { wall: 'e', at: 4, width: 2, kind: 'window', to: null },
      { wall: 'e', at: 9, width: 2, kind: 'window', to: null },
    ]),
    room('gallery', 'Upper Gallery', 1, [0, 0], [18, 6], 'stone-tiles', 'stone', [
      { wall: 'n', at: 5, width: 2, kind: 'window', to: null },
      { wall: 'n', at: 11, width: 2, kind: 'window', to: null },
    ]),
  ];
  const stairs = [
    {
      kind: 'grand-winding',
      rot: 0,
      from: { space: 'ground', level: 0, x: 15.5, z: 3.5 },
      to: { space: 'gallery', level: 1, x: 15.5, z: 3.5 },
    },
  ];
  const objects = [
    // Ceremonial north wall: hearth, 5 guild crest banners (slots 0..4), reserved dais trophy cells [6,0],[8,0],[10,0],[12,0]
    furn('guild-lantern-nw', 'lantern', 'ground', [0, 0], 0),
    furn('guild-hearth', 'grand-hearth', 'ground', [1, 0], 0),
    wallFurn('guild-sconce-n1', 'wall-sconce', 'ground', 'n', 4, 1),
    wallFurn('guild-banner-0', 'guild-crest-banner', 'ground', 'n', 5, 1, { data: { bannerSlot: 0 } }),
    wallFurn('guild-banner-1', 'guild-crest-banner', 'ground', 'n', 7, 1, { data: { bannerSlot: 1 } }),
    wallFurn('guild-banner-2', 'guild-crest-banner', 'ground', 'n', 9, 1, { data: { bannerSlot: 2 } }),
    wallFurn('guild-banner-3', 'guild-crest-banner', 'ground', 'n', 11, 1, { data: { bannerSlot: 3 } }),
    wallFurn('guild-banner-4', 'guild-crest-banner', 'ground', 'n', 13, 1, { data: { bannerSlot: 4 } }),
    wallFurn('guild-sconce-n2', 'wall-sconce', 'ground', 'n', 15, 1),
    wallFurn('guild-sconce-w1', 'wall-sconce', 'ground', 'w', 2, 1),
    wallFurn('guild-sconce-w2', 'wall-sconce', 'ground', 'w', 7, 1),
    wallFurn('guild-sconce-w3', 'wall-sconce', 'ground', 'w', 12, 1),
    wallFurn('guild-sconce-e1', 'wall-sconce', 'ground', 'e', 7, 1),
    wallFurn('guild-sconce-e2', 'wall-sconce', 'ground', 'e', 12, 1),

    // Central strategy map table & ceremonial rugs
    furn('guild-map-table', 'map-table', 'ground', [8, 4], 0),
    furn('guild-rug-dais-w', 'rug-long', 'ground', [6, 1], 0),
    furn('guild-rug-dais-e', 'rug-long', 'ground', [10, 1], 0),
    furn('guild-rug-center', 'rug-round', 'ground', [8, 4], 0),
    furn('guild-rug-entry', 'rug-long', 'ground', [7, 11], 0),
    furn('guild-candle-sw', 'candle-stand', 'ground', [6, 12], 0),
    furn('guild-candle-se', 'candle-stand', 'ground', [11, 12], 0),
    furn('guild-tree-sw', 'potted-tree', 'ground', [1, 12], 0),
    furn('guild-tree-se', 'potted-tree', 'ground', [16, 12], 0),
    furn('guild-armchair-w', 'armchair', 'ground', [1, 6], 1),
    furn('guild-armchair-e', 'armchair', 'ground', [16, 7], 3),

    // Ground floor game tables: 1 Poker, 2 Chess, 1 Liar's Dice
    ...gameTable(venueId, {
      shortId: 'poker-1', game: 'poker', label: 'Champions Poker',
      space: 'ground', at: [3, 8], seats: sixSeats(3, 8),
    }),
    ...gameTable(venueId, {
      shortId: 'chess-1', game: 'chess', label: 'West Strategist Chess',
      space: 'ground', at: [3, 4], seats: twoSeatsEW(3, 4),
    }),
    ...gameTable(venueId, {
      shortId: 'chess-2', game: 'chess', label: 'East Strategist Chess',
      space: 'ground', at: [12, 4], seats: twoSeatsEW(12, 4),
    }),
    ...gameTable(venueId, {
      shortId: 'dice-1', game: 'liars-dice', label: 'Guild Liar\'s Dice',
      space: 'ground', at: [13, 8], chairRef: 'stool', seats: fourSeats(13, 8),
    }),

    // Upper gallery: 1 Chess table, banners & armchairs
    ...gameTable(venueId, {
      shortId: 'chess-3', game: 'chess', label: 'Gallery Grandmaster Chess',
      space: 'gallery', at: [8, 2], seats: twoSeatsEW(8, 2),
    }),
    furn('gallery-armchair-1', 'armchair', 'gallery', [2, 2], 0),
    furn('gallery-armchair-2', 'armchair', 'gallery', [4, 2], 0),
    furn('gallery-armchair-3', 'armchair', 'gallery', [11, 2], 0),
    furn('gallery-lamp-w', 'floor-lamp', 'gallery', [1, 1], 0),
    furn('gallery-lamp-e', 'floor-lamp', 'gallery', [12, 1], 0),
    furn('gallery-rug-center', 'rug-long', 'gallery', [7, 3], 0),
    wallFurn('gallery-banner-w', 'guild-crest-banner', 'gallery', 'n', 2, 1),
    wallFurn('gallery-banner-c', 'guild-crest-banner', 'gallery', 'n', 8, 1),
    wallFurn('gallery-banner-e', 'guild-crest-banner', 'gallery', 'n', 14, 1),
    wallFurn('gallery-sconce-w', 'wall-sconce', 'gallery', 'n', 3, 1),
    wallFurn('gallery-sconce-e', 'wall-sconce', 'gallery', 'n', 13, 1),
  ];
  return { v: HOME_VERSION, spaces, objects, stairs };
}

function buildLibrary(venueId) {
  const spaces = [
    room('ground', 'The Map Room', 0, [0, 0], [14, 12], 'birch-parquet', 'wood-panel', [
      { wall: 's', at: 6, width: 2, kind: 'door', to: null },
      { wall: 'w', at: 5, width: 2, kind: 'window', to: null },
      { wall: 'e', at: 5, width: 2, kind: 'window', to: null },
    ]),
    room('mezzanine', 'Reading Mezzanine', 1, [0, 0], [14, 5], 'birch-parquet', 'wood-panel', [
      { wall: 'n', at: 3, width: 2, kind: 'window', to: null },
      { wall: 'n', at: 9, width: 2, kind: 'window', to: null },
    ]),
  ];
  const stairs = [
    {
      kind: 'l-shaped',
      turn: 'left',
      finish: 'library',
      rot: 0,
      from: { space: 'ground', level: 0, x: 11, z: 2.5 },
      to: { space: 'mezzanine', level: 1, x: 11, z: 2.5 },
    },
  ];
  const objects = [
    // Bookshelves, grand hearth & reading lamps
    furn('lib-lamp-nw', 'floor-lamp', 'ground', [0, 0], 0),
    furn('lib-shelf-n1', 'bookshelf', 'ground', [1, 0], 0),
    furn('lib-shelf-n2', 'bookshelf', 'ground', [2, 0], 0),
    furn('lib-shelf-n3', 'bookshelf', 'ground', [3, 0], 0),
    furn('lib-hearth', 'grand-hearth', 'ground', [5, 0], 0),
    furn('lib-shelf-n4', 'bookshelf', 'ground', [10, 0], 0),
    furn('lib-shelf-n5', 'bookshelf', 'ground', [11, 0], 0),
    furn('lib-shelf-n6', 'bookshelf', 'ground', [12, 0], 0),
    furn('lib-lamp-ne', 'floor-lamp', 'ground', [13, 0], 0),
    furn('lib-shelf-w1', 'bookshelf', 'ground', [0, 2], 1),
    furn('lib-shelf-w2', 'bookshelf', 'ground', [0, 3], 1),
    furn('lib-shelf-w3', 'bookshelf', 'ground', [0, 8], 1),
    furn('lib-shelf-w4', 'bookshelf', 'ground', [0, 9], 1),
    furn('lib-plant-e1', 'potted-plant', 'ground', [13, 7], 0),
    furn('lib-lamp-e1', 'floor-lamp', 'ground', [13, 8], 0),

    // Map table, reading armchairs & rugs
    furn('lib-map-table', 'map-table', 'ground', [6, 3], 0),
    furn('lib-armchair-sw', 'armchair', 'ground', [1, 10], 1),
    furn('lib-armchair-se', 'armchair', 'ground', [12, 10], 3),
    furn('lib-lamp-sw', 'floor-lamp', 'ground', [0, 11], 0),
    furn('lib-lamp-se', 'floor-lamp', 'ground', [13, 11], 0),
    furn('lib-plant-sw', 'potted-plant', 'ground', [4, 11], 0),
    furn('lib-plant-se', 'potted-plant', 'ground', [9, 11], 0),
    furn('lib-rug-map', 'rug-round', 'ground', [6, 3], 0),
    furn('lib-rug-hearth', 'rug-long', 'ground', [5, 1], 0),
    furn('lib-rug-entry', 'rug-long', 'ground', [5, 10], 0),
    wallFurn('lib-sconce-n1', 'wall-sconce', 'ground', 'n', 4, 1),
    wallFurn('lib-clock-n', 'wall-clock', 'ground', 'n', 8, 1),
    wallFurn('lib-sconce-n2', 'wall-sconce', 'ground', 'n', 9, 1),
    wallFurn('lib-painting-w', 'painting', 'ground', 'w', 1, 1),
    wallFurn('lib-painting-e', 'painting', 'ground', 'e', 1, 1),

    // Game tables: 2 Chess, 1 Checkers, 1 Liar's Dice
    ...gameTable(venueId, {
      shortId: 'chess-1', game: 'chess', label: 'West Study Chess',
      space: 'ground', at: [3, 3], seats: twoSeatsEW(3, 3),
    }),
    ...gameTable(venueId, {
      shortId: 'chess-2', game: 'chess', label: 'East Study Chess',
      space: 'ground', at: [6, 6], seats: twoSeatsEW(6, 6),
    }),
    ...gameTable(venueId, {
      shortId: 'checkers-1', game: 'checkers', label: 'Parlour Checkers',
      space: 'ground', at: [3, 7], seats: twoSeatsEW(3, 7),
    }),
    ...gameTable(venueId, {
      shortId: 'dice-1', game: 'liars-dice', label: 'Cartographer\'s Liar\'s Dice',
      space: 'ground', at: [10, 7], chairRef: 'wooden-chair', seats: fourSeats(10, 7),
    }),

    // Upper Reading Mezzanine: bookshelves, reading armchairs & Grandmaster Chess
    furn('mezz-lamp-nw', 'floor-lamp', 'mezzanine', [0, 0], 0),
    furn('mezz-shelf-n1', 'bookshelf', 'mezzanine', [1, 0], 0),
    furn('mezz-shelf-n2', 'bookshelf', 'mezzanine', [2, 0], 0),
    furn('mezz-shelf-n3', 'bookshelf', 'mezzanine', [5, 0], 0),
    furn('mezz-shelf-n4', 'bookshelf', 'mezzanine', [6, 0], 0),
    furn('mezz-shelf-n5', 'bookshelf', 'mezzanine', [7, 0], 0),
    furn('mezz-shelf-n6', 'bookshelf', 'mezzanine', [8, 0], 0),
    furn('mezz-shelf-n7', 'bookshelf', 'mezzanine', [12, 0], 0),
    furn('mezz-lamp-ne', 'floor-lamp', 'mezzanine', [13, 0], 0),
    furn('mezz-armchair-1', 'armchair', 'mezzanine', [1, 3], 1),
    furn('mezz-armchair-2', 'armchair', 'mezzanine', [2, 4], 2),
    furn('mezz-armchair-3', 'armchair', 'mezzanine', [8, 3], 3),
    furn('mezz-lamp-sw', 'floor-lamp', 'mezzanine', [0, 4], 0),
    furn('mezz-plant-se', 'potted-plant', 'mezzanine', [13, 4], 0),
    furn('mezz-rug-chess', 'rug-long', 'mezzanine', [4, 2], 0),
    wallFurn('mezz-sconce-1', 'wall-sconce', 'mezzanine', 'n', 2, 1),
    wallFurn('mezz-sconce-2', 'wall-sconce', 'mezzanine', 'n', 7, 1),
    wallFurn('mezz-painting-w', 'painting', 'mezzanine', 'w', 2, 1),
    ...gameTable(venueId, {
      shortId: 'chess-3', game: 'chess', label: 'Grandmaster Chess',
      space: 'mezzanine', at: [5, 2], seats: twoSeatsEW(5, 2),
    }),
  ];
  return { v: HOME_VERSION, spaces, objects, stairs };
}

export function hallLayout(venueId) {
  const kind = hallKindOf(venueId);
  if (!kind) return null;
  if (kind === 'tavern') return buildTavern(venueId);
  if (kind === 'guild') return buildGuild(venueId);
  return buildLibrary(venueId);
}

export function hallTables(venueId) {
  const kind = hallKindOf(venueId);
  const doc = hallLayout(venueId);
  if (!doc) return [];
  const spaceLevel = new Map(doc.spaces.map((s) => [s.id, s.level]));
  const byUid = new Map(doc.objects.map((o) => [o.uid, o]));
  const tables = [];
  for (const obj of doc.objects) {
    if (!obj.data?.tableId || !Array.isArray(obj.data.seatKeys)) continue;
    const { tableId, game, label, maxSeats, seatKeys } = obj.data;
    const seats = seatKeys.map((seatKey, seatIndex) => {
      const chairUid = seatKey.split('#')[0];
      const chair = byUid.get(chairUid);
      return {
        seatIndex,
        seatKey,
        uid: chairUid,
        at: chair ? [...chair.at] : null,
        rot: chair?.rot ?? 0,
      };
    });
    tables.push({
      tableId,
      uid: obj.uid,
      venueId,
      hallKind: kind,
      game,
      label,
      space: obj.space,
      level: spaceLevel.get(obj.space) ?? 0,
      at: [...obj.at],
      maxSeats,
      seatKeys: [...seatKeys],
      seats,
    });
  }
  return tables;
}

export function hallSeats(venueId) {
  const doc = hallLayout(venueId);
  if (!doc) return new Map();
  const objByUid = new Map(doc.objects.map((o) => [o.uid, o]));
  const seats = new Map();
  for (const seat of seatsOf(doc, (ref) => SEAT_ANCHORS.get(ref))) {
    if (!seat.approach) continue;
    const obj = objByUid.get(seat.uid);
    if (obj?.data?.tableId) {
      seats.set(seat.key, { ...seat, tableId: obj.data.tableId, seatIndex: obj.data.seatIndex, game: obj.data.game });
    } else {
      seats.set(seat.key, seat);
    }
  }
  return seats;
}

export function hallMeta(venueId) {
  const kind = hallKindOf(venueId);
  if (!kind) return null;
  const info = HALL_INFO[kind];
  const tables = hallTables(venueId);
  return {
    id: venueId,
    kind,
    name: info.name,
    subtitle: info.subtitle,
    capacity: HALL_CAPACITY,
    levels: info.levels,
    tables: tables.length,
  };
}
