// The combat stage every environment builds its spots from (docs/ranked-game.md "Combat stage"): the month's boss stands at the centre of the
// stage and the three heroes stand round it on small rank plinths, on a ring, each at the angle of where the player really is (their
// longitude, the bearing round the globe). Two players in the same city stand close together, a player on the other side of the world stands
// on the other side of the boss. Every hero faces the boss.
//
//   ringLayout(locations, places, { x, z, boss, bossWidth, raid }) -> { players, plinths, boss, angles, rotation, gap }   (pure, test/ring-layout.test.js)
//              raid: { min, max, fits(x, z), obstacles: [{ x, z, r }] } where places 4 and below may stand, in world units (stage.raid,
//              each environment's own floor; see raidSeats)
//   combatLayout({ x, z, boss })                  -> the same for players with no place yet (what an environment builds before the game says)
//
//   locations  { [player id]: { lat, lon } | null }   rounded to one decimal; only the longitude is used
//   places     { [player id]: 1 | 2 | 3 }              the board's place; a missing or repeated place takes a free one, in id order
//   x, z       the centre of the stage, where the boss stands; boss: the height of its feet (its own dais); bossWidth: how wide it stands (the wider, the
//              further to the side a hero must be to be clear of it; default: RING.boss)
//   players[i] the spot of the player in place i + 1, { x, y, z }: the top of that plinth, where the feet go (stage.players, mutated in place by the scene)
//   plinths[i] { x, z, h, n, id, angle, r }: the plinth of place n, its height, the player on it, and where it stands on the ring
//
// The rules, in this order (constants in RING):
//  1. Angle. A player with a place stands at their longitude, as a bearing round the boss. Players with none take the middle of the biggest gap
//     between the others, evenly (one placed hero: the rest take its flank and the far side; nobody placed: the same, against the first).
//  2. Spacing. Plinths never overlap: neighbours are pushed apart until their centres are RING.chord apart, so one city makes a tight pair or
//     trio, never a pile.
//  3. Radius. 1st place stands a little nearer the boss (RING.first), the others on RING.r.
//  4. Rotation. The ring turns as a whole, because the longitudes only say who is near whom, not where the camera is (it sits on +z, the
//     bearing 180 degrees). The BIGGEST GAP between neighbouring heroes points at the camera when that keeps everyone in view; so the party reads
//     as an arc round the boss's back with the front open. "In view" is heroVisibility(): nobody directly behind the boss (hidden by it) or directly
//     in front of it (hiding it, and showing their back), nobody stacked behind a neighbour on screen (a name tag over a head). When no rotation
//     keeps everyone above RING.ok (a party spread evenly round the ring always has someone near the front or the back), the rotation that
//     maximises the worst hero's visibility wins; ties go to the one closest to the biggest-gap rule. The search is every whole degree, so the
//     answer is deterministic and changes only when the longitudes, the places or the boss's size do.
export const PLINTH = Object.freeze({ w: 1.5, d: 1.5, front: 0.75, heights: Object.freeze([1.0, 0.85, 0.7]) });
export const RING = Object.freeze({
  r: 4.7,       // the ring's radius (2nd and 3rd), world units from the boss's feet
  first: 4.1,   // 1st place stands a little nearer
  chord: 3.0,   // the least distance between two plinth centres on the ring (the plinths are 1.5 across)
  boss: 2.4,    // the sideways distance from the boss's axis at which a hero stands clear of its body (half its width plus the hero's)
  tag: 1.8,     // the sideways distance between two heroes below which one's name tag lands on the other
  ok: 0.9,      // a rotation is good enough when the least visible hero scores this
  view: 15,     // about how far the default camera is from the boss (perspective: a hero further back looks closer to the axis)
  next: 45,     // degrees from the one placed hero to the flank neighbour that has no place yet (see ringAngles)
});

const RAD = Math.PI / 180;
const wrap360 = (a) => ((a % 360) + 360) % 360;
const wrap180 = (a) => wrap360(a + 180) - 180;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const radiusOf = (place) => (place === 1 ? RING.first : RING.r);
// the least angle between two plinths, from their own radii (the nearer one is the tighter)
const minAngle = (a, b) => 2 * Math.asin(Math.min(1, RING.chord / (2 * Math.min(a.r, b.r)))) / RAD;

// How well one hero reads from the camera, 0..1. theta: degrees from the camera's side of the boss (0 = in front of it, 180 = right behind it).
// Behind the boss a hero is hidden unless it stands clear of its body; in front of it a hero hides the boss and turns its back, so a
// hero scores most at the sides and the back corners.
// clearAt: the sideways distance from the boss's axis at which a hero stands clear of its body (clearOf(bossWidth); default RING.boss).
export function heroVisibility(theta, r = RING.r, clearAt = RING.boss) {
  const t = theta * RAD, c = Math.cos(t);
  const side = Math.abs(Math.sin(t)) * r * (RING.view / (RING.view + Math.max(0, -r * c))); // a hero behind the boss is further from the camera, so it looks closer to the boss's axis
  const lo = c < 0 ? 1.0 : 0.6; // behind: fully hidden within a unit of the axis; in front: hides the middle of the boss
  const clear = clamp01((side - lo) / (Math.max(clearAt, lo + 0.5) - lo));
  const face = 0.55 + 0.45 * Math.min(1, 1 - c); // facing the boss from the front shows the back of the head
  return clear * face;
}

// Bearings (degrees, 0 = north / the far side, 180 = the camera's side) of the heroes before the ring turns, spaced. items: [{ id, place, lon|null }].
export function ringAngles(items, flip = 1) {
  const out = items.map((i) => ({ id: i.id, place: i.place, r: radiusOf(i.place), a: Number.isFinite(i.lon) ? wrap360(i.lon) : NaN }));
  if (out.length && out.every((o) => Number.isNaN(o.a))) out[0].a = 0; // nobody has a place: the first stands anywhere and the rest are placed against it
  const have = out.filter((o) => !Number.isNaN(o.a)), none = out.filter((o) => Number.isNaN(o.a));
  if (none.length) {
    const sorted = have.map((o) => o.a).sort((x, y) => x - y);
    let at = sorted[0], size = 0; // the biggest gap between the placed heroes: from `at` going up by `size`
    sorted.forEach((a, k) => { const next = k + 1 < sorted.length ? sorted[k + 1] : sorted[0] + 360, g = next - a; if (g > size + 1e-9) { size = g; at = a; } });
    // Evenly in that gap. If it is the whole ring (one hero placed, or all of them in one city) there is no middle to take: a lone hero stands across
    // the boss from them, and two take the placed hero's flank (RING.next degrees on) and the far side, a pair and a single, which reads best.
    none.forEach((o, k) => { o.a = wrap360(size >= 359.999 ? at + (none.length === 1 ? 180 : flip * (k === 0 ? RING.next : 180 + RING.next)) : at + (size * (k + 1)) / (none.length + 1)); });
  }
  // spacing: push neighbours apart until their plinths clear each other
  for (let pass = 0; pass < 300 && out.length > 1; pass++) {
    out.sort((p, q) => p.a - q.a || p.place - q.place);
    let moved = false;
    for (let k = 0; k < out.length; k++) {
      const p = out[k], q = out[(k + 1) % out.length], gap = k === out.length - 1 ? q.a + 360 - p.a : q.a - p.a;
      const min = minAngle(p, q);
      if (gap < min - 1e-9) { const push = (min - gap) / 2; p.a -= push; q.a += push; moved = true; }
    }
    for (const o of out) o.a = wrap360(o.a);
    if (!moved) break;
  }
  return out;
}

// How well the least visible hero (or the closest pair on screen) reads when the ring is turned by rot degrees, 0..1.
export function ringScore(spread, rot, clearAt = RING.boss) {
  const spots = spread.map((s) => { const th = wrap180(s.a + rot - 180); return { th, r: s.r, x: s.r * Math.sin(th * RAD) }; });
  let worst = 1;
  for (const p of spots) worst = Math.min(worst, heroVisibility(p.th, p.r, clearAt));
  for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) worst = Math.min(worst, 0.7 + 0.3 * clamp01(Math.abs(spots[i].x - spots[j].x) / RING.tag)); // a pair stacked one behind the other costs less than a hero hidden
  return worst;
}

// The rotation (degrees, added to every bearing) of the ring: the biggest gap towards the camera when everyone stays in view, else the best view.
export function ringRotation(spread, clearAt = RING.boss) {
  if (spread.length < 2) return spread.length ? wrap360(180 - spread[0].a) : 0;
  const sorted = [...spread].sort((p, q) => p.a - q.a);
  let size = -1, centre = 0;
  sorted.forEach((p, k) => { const next = k + 1 < sorted.length ? sorted[k + 1].a : sorted[0].a + 360, g = next - p.a; if (g > size + 1e-9) { size = g; centre = p.a + g / 2; } });
  const ideal = wrap360(180 - centre); // turns the biggest gap's middle to the camera
  const score = (rot) => ringScore(spread, rot, clearAt);
  const off = (rot) => Math.abs(wrap180(rot - ideal));
  let best = null;
  for (let rot = 0; rot < 360; rot++) {
    const sc = score(rot), good = sc >= RING.ok;
    // good rotations beat the rest and the nearest to the biggest-gap rule wins among them; otherwise the best view (to 2 decimals), then the nearest
    const key = good ? [1, 0, -off(rot)] : [0, Math.round(sc * 100) / 100, -off(rot)];
    if (!best || key[0] > best.key[0] || (key[0] === best.key[0] && (key[1] > best.key[1] || (key[1] === best.key[1] && key[2] > best.key[2])))) best = { rot, key };
  }
  return best.rot;
}

// The sideways distance from a boss's axis at which a hero stands clear of its body: half its width plus the hero's and some air, never less than RING.boss.
export const clearOf = (bossWidth) => (Number.isFinite(bossWidth) ? Math.max(RING.boss, bossWidth / 2 + 0.9) : RING.boss);

// Seats for the raid round the podium: everyone below third place stands on the ground, scattered all round the boss and at
// every distance the floor allows: from just outside the boss's dais (min) out to max, wherever the environment's own floor test
// says a hero may stand (fits(dx, dz), relative to the boss: inside the walls, off the lava, out of the pond) and clear of its
// props (avoid: [{ x, z, r }]). Each environment says its own: stage.raid. Each player's spot comes from their id (a stable pseudo-random bearing and distance),
// so a player keeps their spot from one visit to the next and a newcomer does not reshuffle the crowd. Better ranks are seated
// first and lean nearer the boss; a spot that is taken (closer than RAID.gap to someone, or on a podium plinth) is drawn again.
// Pure: (ids in standings order, { min, max, fits, avoid }) -> [{ r, angle }] in the same order.
export const RAID = Object.freeze({ min: 3.0, max: 6.6, gap: 1.35, plinth: 1.45 });
const unit = (text, salt) => { // FNV-1a of the text, mixed (murmur3's finaliser) so ids one letter apart land far apart; [0, 1)
  let h = 2166136261 ^ salt;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};
export function raidSeats(ids, { min = RAID.min, max = RAID.max, fits = () => true, avoid = [] } = {}) {
  const seats = [], taken = [], lo = Math.min(min, max), hi = Math.max(min, max);
  const clear = (x, z, gap) => fits(x, z) && taken.every(([u, w]) => Math.hypot(x - u, z - w) >= gap) && avoid.every((p) => Math.hypot(x - p.x, z - p.z) >= (p.r ?? RAID.plinth));
  for (const [i, id] of ids.entries()) {
    // how far out a rank may reach: 4th place stays near the dais (a small team stands together, all in the picture), 28th and
    // below anywhere on the floor (by rank alone, so a newcomer at the bottom moves nobody)
    const reach = 0.3 + 0.7 * Math.min(1, i / 24);
    let spot = null;
    for (let n = 0, gap = RAID.gap; !spot; n++) {
      if (n && n % 120 === 0) gap *= 0.9; // a crowd bigger than the floor: stand a little closer
      const angle = unit(String(id), 2 * n + 1) * 360, u = unit(String(id), 2 * n + 2) * reach;
      const r = Math.sqrt(lo * lo + u * (hi * hi - lo * lo)); // even over the area, not bunched at the middle
      const rad = angle * RAD, x = r * Math.sin(rad), z = -r * Math.cos(rad);
      if (clear(x, z, gap) || n > 3000) spot = { r, angle, x, z };
    }
    taken.push([spot.x, spot.z]);
    seats.push({ r: spot.r, angle: spot.angle });
  }
  return seats;
}

export function ringLayout(locations = {}, places = {}, { x = 0, z = 0, boss = 0, bossWidth, raid = {} } = {}) {
  // Reserve valid places, then assign guests (including ranks far below the spotlight) free slots.
  const ids = Object.keys(places), taken = new Set(), placeOf = new Map();
  for (const id of ids) { const p = places[id]; if (Number.isInteger(p) && p >= 1 && p <= Math.max(3, ids.length) && !taken.has(p)) { taken.add(p); placeOf.set(id, p); } }
  let free = 1;
  for (const id of ids) {
    if (placeOf.has(id)) continue;
    while (taken.has(free)) free++;
    taken.add(free); placeOf.set(id, free);
  }
  // Only the podium needs the longitude/visibility search; everyone else joins the raid (raidSeats).
  const items = [], guests = ids.length - 3;
  for (const [id, place] of placeOf) if (place <= 3) items.push({ id, place, lon: Number.isFinite(locations?.[id]?.lon) ? locations[id].lon : NaN });
  items.sort((p, q) => p.place - q.place);
  // the defaults of a ring with no gap to take (one hero placed) can lean either way round it; the better-looking of the two wins
  const clear = clearOf(bossWidth);
  let spread = ringAngles(items), rotation = ringRotation(spread, clear);
  if (items.some((i) => !Number.isFinite(i.lon))) {
    const mirror = ringAngles(items, -1), turn = ringRotation(mirror, clear);
    if (ringScore(mirror, turn, clear) > ringScore(spread, rotation, clear) + 1e-9) { spread = mirror; rotation = turn; }
  }
  const plinths = [], angles = {};
  for (const s of spread) {
    const a = wrap360(s.a + rotation), rad = a * RAD, h = PLINTH.heights[s.place - 1];
    angles[s.id] = a;
    plinths[s.place - 1] = { x: x + s.r * Math.sin(rad), z: z - s.r * Math.cos(rad), h, n: s.place, id: s.id, angle: a, r: s.r };
  }
  // a place nobody holds (fewer than three players) stays on the ring at its own default, so every environment still has its three plinths
  for (let i = 0; i < 3; i++) if (!plinths[i]) {
    const a = wrap360(180 + (i - 1) * 120), rad = a * RAD, r = radiusOf(i + 1);
    plinths[i] = { x: x + r * Math.sin(rad), z: z - r * Math.cos(rad), h: PLINTH.heights[i], n: i + 1, id: null, angle: a, r };
  }
  if (guests > 0) {
    // The raid: everyone below the podium stands on the ground (h 0, no plinth), scattered round the boss (raidSeats).
    const guestIds = [...placeOf].filter(([, n]) => n > 3).sort((p, q) => p[1] - q[1]).map(([id]) => id);
    // the podium plinths and the environment's own props on the floor (raid.obstacles, world x/z) are no place to stand
    const avoid = [...plinths.slice(0, 3).filter(Boolean).map((p) => ({ x: p.x, z: p.z })), ...(raid.obstacles ?? [])].map((p) => ({ x: p.x - x, z: p.z - z, r: p.r }));
    const fits = raid.fits ? (dx, dz) => raid.fits(x + dx, z + dz) : undefined;
    const seats = raidSeats(guestIds, { min: raid.min, max: raid.max, fits, avoid });
    for (const [id, n] of placeOf) if (n > 3) {
      const { r, angle } = seats[n - 4], rad = angle * RAD;
      angles[id] = angle;
      plinths[n - 1] = { x: x + r * Math.sin(rad), z: z - r * Math.cos(rad), h: 0, n, id, angle, r };
    }
  }
  return { plinths, players: plinths.map((p) => ({ x: p.x, y: p.h, z: p.z })), boss: { x, y: boss, z }, angles, rotation };
}

// Before the game knows where anybody is (an environment builds its plinths from this; the scene moves them once it does): three players, no places.
export const combatLayout = ({ x = 0, z = 0, boss = 0 } = {}) => ringLayout({}, { a: 1, b: 2, c: 3 }, { x, z, boss });
