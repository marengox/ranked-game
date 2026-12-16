// Survey the finished district, not a second copy of the generator. Anchors
// describe search areas only: shores, gradients, lanes and plots vary by seed.
const landmarks = [
  {
    id: 'pass-cairn', name: 'Red Thread Cairn', clue: 'Blue Pass',
    hint: 'Follow the north trail to the saddle. A red pennant marks the stack of stones.',
    note: 'Each slate carries a single carved boot. At the top, a strip of red wool points back down the pass.',
    anchor: [10, -68], accepts: ({ y }) => y >= 7 && y < 9,
  },
  {
    id: 'pool-heron', name: 'The Waiting Heron', clue: 'Western pool',
    hint: 'Follow the brook west until it widens. Look for a white bird on the bank.',
    note: 'The heron is carved from one piece of willow. Its beak stops just short of its reflection.',
    anchor: [-50, 15], shore: true,
  },
  {
    id: 'tide-bell', name: 'Old Tide Bell', clue: 'Gullhaven sands',
    hint: 'Take the port road south. Walk east along the sand, away from the pier.',
    note: 'Sand fills the bell up to its lip. Under the green copper, a line of tiny boats sails in a circle.',
    anchor: [3, 33], accepts: ({ surface }) => surface === 'sand',
  },
  {
    id: 'spring-lotus', name: 'The First Blossom', clue: 'Eastern spring',
    hint: 'Walk upstream to the east. Pink petals show where the brook begins.',
    note: 'Warm water bubbles through a cup of glazed petals. Someone has painted a little silver fish inside.',
    anchor: [48, 0], shore: true,
  },
  {
    id: 'reef-wheel', name: 'The Lost Helm', clue: 'Eastern reef',
    hint: 'Swim or sail east of the pier. Search the dark outcrops for a ship’s wheel.',
    note: 'The spokes are worn smooth by salt. The lone brass handle still points to the sky.',
    anchor: [6, 52], shore: true, accepts: ({ surface }) => surface === 'rock',
  },
  {
    id: 'summit-light', name: 'Last Light', clue: 'Western summit',
    hint: 'Climb the high ridge west of Blue Pass. Find the lantern above the trees.',
    note: 'The ridge lamp has no wick. Facets in the amber catch the last sunlight long after dusk in the valley.',
    anchor: [-24, -62], accepts: ({ y }) => y >= 14,
  },
];

const directions = [[0, 1], [1, 0], [-1, 0], [0, -1]];
const paved = new Set(['cobble', 'path', 'plank']);

// Search outwards so most surveys only need a handful of surface reads.
function locate(district, { anchor: [u, v], accepts, shore, ...story }) {
  const { clear, site, ground, homes, venues = [] } = district;
  for (let r = 0; r <= 9; r++) {
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      const x = u + i + 0.5, z = v + j + 0.5;
      const cell = site(x, z);
      if (cell.surface === 'water' || paved.has(cell.surface) || (accepts && !accepts(cell))) continue;
      if (shore && !directions.some(([dx, dz]) => ground(x + dx, z + dz) === 'water')) continue;
      if (homes.some(({ center }) => Math.abs(center.x - x) < 6.5 && Math.abs(center.z - z) < 6.5)
        || venues.some(({ center }) => Math.hypot(center.x - x, center.z - z) < 4)
        || !clear(x, z)) continue;
      for (const [dx, dz] of directions) {
        const a = x + dx, b = z + dz;
        const land = site(a, b);
        if (land.surface === 'water' || Math.abs(land.y - cell.y) > 0.5 || !clear(a, b)) continue;
        const landing = { x: a, z: b, yaw: Math.atan2(-dx, -dz) };
        return { ...story, x, z, y: cell.y, radius: 2.6, obstacle: 0.45, landing };
      }
    }
  }
}

export function discoverySites(district) {
  return landmarks.map(site => locate(district, site)).filter(Boolean);
}
