import fixture from '../src/data/fixture.json' with { type: 'json' };
import { appearanceKey, defaultAppearance } from '../src/game/appearance.js';
import { defaultLoadout, ITEMS } from '../src/game/catalog.js';
import { createDistrict } from '../src/world/district.js';
import { memoryStorage } from '../src/game/inventory.js';
import { createJournalStore } from '../src/world/journal.js';

function company() {
  const players = fixture.board.players.slice(), me = fixture.me.player;
  const appearances = Object.fromEntries(players.map(({ id }) => [id, defaultAppearance(id)]));
  const looks = new Set(Object.values(appearances).map(appearanceKey));
  for (let serial = 1; players.length < 500; serial++) {
    const id = 'village-resident-' + serial, appearance = defaultAppearance(id);
    const key = appearanceKey(appearance);
    if (looks.has(key)) continue;
    looks.add(key);
    appearances[id] = appearance;
    players.push({ id, name: 'Resident ' + serial, place: players.length + 1 });
  }
  const outfits = ITEMS.filter(item => item.slot === 'torso');
  const loadouts = Object.fromEntries(players.map(({ id }, slot) =>
    [id, { ...defaultLoadout(), torso: outfits[slot % outfits.length].id }]));
  return { players, me, game: { appearances, loadouts } };
}

// Staggered rows around the fountain. Reserve room for the whole walking
// circle, not just its centre, and leave a lane for the camera carrier.
function square(district) {
  const spots = [];
  for (let row = -10; row <= 10; row++) for (let col = -16; col <= 16; col++) {
    const x = (col + 0.5 * (row % 2)) * 0.7, z = 1.2 + row * 0.63;
    if (Math.abs(x) < 2 && z > 7) continue;
    let clear = true;
    for (let i = 0; i < 16; i++) {
      const a = Math.PI * i / 8, u = x + 0.28 * Math.cos(a), v = z + 0.28 * Math.sin(a);
      if (!district.clear(u, v) || district.ground(u, v) === 'water') clear = false;
    }
    if (clear) spots.push([x, z]);
  }
  const distance = ([x, z]) => x * x + (z - 1.2) ** 2;
  return spots.sort((a, b) => distance(a) - distance(b)).slice(0, 499);
}

const neighbours = [[-3, 0], [4, 2], [-1, 8], [1, 12], [-6, 21], [-11, 28], [-13, 37], [-13, 48]];

// Keys are relative to the camera. Turn north through the normal orbit
// controls. Use position thresholds instead of timers so slow frames don't
// walk off the bridge, even when the Village clamps its simulation step.
function begin(canvas, gathering) {
  const win = canvas.ownerDocument.defaultView;
  function drag(type, clientX, clientY) {
    canvas.dispatchEvent(new win.PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, clientX, clientY }));
  }
  drag('pointerdown', 0, 0);
  drag('pointermove', 61, gathering ? 140 : 0);
  drag('pointerup', 61, gathering ? 140 : 0);
  // Reproduce the original 22-cell overview, not the new castle zoom limit.
  if (gathering) canvas.dispatchEvent(new win.WheelEvent('wheel', { deltaY: 347.41 }));

  const route = gathering ? [['d', 1], ['a', -1]] : [
    ['s', 21], ['a', -11], ['s', 30], ['a', -13.5], ['s', 51],
    ['w', 30], ['d', -11], ['w', 21], ['d', 0], ['w', 3],
  ];
  const key = (type, key) => win.dispatchEvent(new win.KeyboardEvent(type, { key, cancelable: true }));
  let leg = 0, held;
  return ({ x, z }) => {
    const [direction, target] = route[leg];
    const atTurn = { s: z >= target, w: z <= target, d: x >= target, a: x <= target };
    if (atTurn[direction]) leg = (leg + 1) % route.length;
    const next = route[leg][0];
    if (next === held) return;
    if (held) key('keyup', held);
    held = next;
    key('keydown', held);
  };
}

export function createReplay(mode) {
  if (!['roam', 'square'].includes(mode)) throw new Error('Use ?mode=roam or ?mode=square.');
  const gathering = mode === 'square';
  const { players, me, game } = company();
  const addresses = players.map(({ id }, slot) => ({ id, slot }));
  const district = createDistrict({ seed: 'demo', addresses, surveySize: addresses.length + 64 });
  const store = createJournalStore({ data: { source: 'fixture', me }, seed: district.seed, storage: memoryStorage() });
  const spawn = gathering ? { x: 0, z: 8.75, yaw: Math.PI } : district.spawn;
  const sky = { phase: 'day', daylight: 1, weather: 'storm', intensity: 0.7 };
  const spots = gathering ? square(district) : neighbours;
  const others = players.filter(p => p.id !== me);
  if (gathering && spots.length !== others.length) throw new Error('Not enough clear space in the square.');
  return {
    village: { district, spawn, me, game, players, sky, store, reducedMotion: false, pixelRatio: 1 },
    begin: canvas => begin(canvas, gathering),
    peersAt(ms) {
      return spots.map(([x, z], i) => {
        const a = 0.003 * ms + 0.32 * x + 0.23 * z, sin = Math.sin(a), cos = Math.cos(a);
        return { id: others[i].id, x: x - 0.24 * cos, z: z + 0.24 * sin, yaw: Math.atan2(sin, cos), mode: 'walk' };
      });
    },
  };
}
