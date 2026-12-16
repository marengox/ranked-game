// One cell per column, 32 texels per cell. Only the higher column emits a
// shared wall, even at a chunk seam. Tops and walls share a single draw.
import * as THREE from 'three';
import { hash, rng } from '../env/meadow/paint.js';

const CHUNK = 24, RADIUS = 120, STEP = 5;
const TILE = 32, VARIANTS = 8;
const ROW = {
  cobble: 0, path: 1, grass: 2, water: 3, rock: 4, snow: 5, turf: 6, soil: 7,
  drift: 8, sand: 9, plank: 10, foam: 11, straw: 12, rush: 13, shale: 14, chips: 15, dune: 16, tide: 17,
};
const ROWS = Object.keys(ROW).length;
const PAVERS = [0xc4ac8a, 0xcbb48e, 0xd0b996, 0xc5ae90, 0xc8b08c];

const BOARDS = [0xb78b5b, 0xc59c66, 0xb98e61, 0xc19763, 0xb4895a];

// The atlas carries the brush marks; the vertex tint scales its base colour
// to the local swatch in linear light. Keep each channel within one byte.
function tint(base, hex) {
  const color = new THREE.Color(hex), paper = new THREE.Color(base);
  return new THREE.Color(color.r / paper.r, color.g / paper.g, color.b / paper.b);
}

const WHITE = new THREE.Color(0xffffff);
// One neutral ground for the natural brushes. That lets two different
// materials meet in linear light using just the existing byte vertex tint.
const PAPER = 0xebebeb, SOIL = 0xc7a87b;
const paint = hex => tint(PAPER, hex);
const greens = [0xa8b965, 0x91ab60, 0x73975a, 0x587e54].map(paint);
const heath = paint(0x939d73), alpine = paint(0x879d82), snow = paint(0xdadfe1);
const stone = {
  // Chipped edge, bulk, wet fracture. Even bare shelves keep their geology.
  slate: [0x8b9ea8, 0x71869b, 0x445660].map(paint),
  granite: [0xb5b8bd, 0x949498, 0x656a74].map(paint),
  sandstone: [0xcea982, 0xbb9166, 0x906547].map(paint),
};
const sand = [0xebcb8b, 0xdab880, 0xc19e73].map(paint);
const earth = {
  loam: tint(SOIL, 0x795d50), clay: tint(SOIL, 0xa26145),
  sand: tint(SOIL, SOIL), peat: tint(SOIL, 0x503c36), scree: tint(SOIL, 0x948576),
};

function atlas() {
  const w = TILE * VARIANTS, h = TILE * ROWS, data = new Uint8Array(w * h * 4);
  const rand = rng(709), roll = n => Math.floor(rand() * n);
  for (let v = 0; v < VARIANTS; v++) {
    function rect(row, x, y, width, height, color) {
      for (let j = y; j < y + height; j++) for (let i = x; i < x + width; i++) {
        const k = 4 * ((row * TILE + j % TILE) * w + v * TILE + (i + TILE) % TILE);
        data[k] = color >> 16; data[k + 1] = color >> 8; data[k + 2] = color; data[k + 3] = 255;
      }
    }

    // Offset courses, thin sand joints and a worn lip, not pink brickwork.
    rect(ROW.cobble, 0, 0, TILE, TILE, 0xb2997a);
    for (let y = 0; y < TILE; y += 8) {
      for (let x = y % 16 - 8; x < 24; x += 16) {
        const color = PAVERS[roll(PAVERS.length)];
        rect(ROW.cobble, x + 1, y, 13, 7, color);
        rect(ROW.cobble, x, y + 1, 15, 5, color);
        rect(ROW.cobble, x + 1, y, 4 + roll(9), 1, 0xd8c29f);
        rect(ROW.cobble, x + 4 + roll(8), y + 4, 2, 1, 0xbfa786);
      }
    }
    // Gullhaven decking runs across the pier. Stagger the butt joints
    // and keep the grain and iron pin heads on their own seeded sequence.
    const wood = rng(7021 + v);
    rect(ROW.plank, 0, 0, TILE, TILE, 0x785a43);
    for (let y = 0; y < TILE; y += 8) {
      const joint = y % 16 === 0 ? 0 : 16;
      rect(ROW.plank, joint + 1, y, 31, 7, BOARDS[Math.floor(wood() * BOARDS.length)]);
      rect(ROW.plank, joint + 1, y, 31, 1, 0xd1ab76);
      rect(ROW.plank, joint + 3, y + 2, 6 + Math.floor(wood() * 12), 1, 0xa97e53);
      rect(ROW.plank, joint + 15, y + 5, 4 + Math.floor(wood() * 9), 1, 0xcda671);
      rect(ROW.plank, joint + 2, y + 4, 1, 1, 0x525054);
      rect(ROW.plank, joint - 2, y + 3, 1, 1, 0x625951);
    }
    rect(ROW.path, 0, 0, TILE, TILE, 0xd3b477);
    for (const row of [ROW.straw, ROW.grass, ROW.rush]) rect(row, 0, 0, TILE, TILE, 0xe8ebe7);
    for (const row of [ROW.chips, ROW.rock, ROW.shale]) rect(row, 0, 0, TILE, TILE, 0xe8e9eb);
    for (const row of [ROW.dune, ROW.sand, ROW.tide]) rect(row, 0, 0, TILE, TILE, 0xebe9e4);
    rect(ROW.water, 0, 0, TILE, TILE, 0x337e85);
    rect(ROW.snow, 0, 0, TILE, TILE, PAPER);
    rect(ROW.drift, 0, 0, TILE, TILE, 0xa9bdc9);
    rect(ROW.turf, 0, 0, TILE, TILE, 0xa8b4b4);
    rect(ROW.soil, 0, 0, TILE, TILE, SOIL);
    rect(ROW.foam, 0, 0, TILE, TILE, 0x337e85);
    for (let n = 0; n < 14; n++) {
      const x = roll(TILE), y = roll(TILE), width = 3 + roll(6);
      rect(ROW.path, x, y, width - 1, 1, n % 2 ? 0xc6a56c : 0xdfc68d);
      // Cropped meadow, pairs of windblown seed heads, clumping rushes.
      const tuft = 1 + roll(2);
      rect(ROW.grass, x, y, width, 2, 0xd6dede);
      rect(ROW.grass, x + 1, y + 2, width - 2, tuft, n % 4 ? 0xd6dede : 0xf7f1e8);
      if (n % 4 === 0) rect(ROW.grass, x + 2, y, 2, 1, 0xfffbe9);
      rect(ROW.straw, x, y, width, 1, 0xd9d9cd);
      rect(ROW.straw, x + 2, y + 1, width - 1, tuft, n % 3 ? 0xf3f0de : 0xfffadf);
      rect(ROW.rush, x, y, 4, 3, 0xd4dedc);
      rect(ROW.rush, x + 1, y + 2, 1, 2 + tuft, 0xc8d5d3);
      rect(ROW.rush, x + 3, y + 2, 2, tuft, 0xf5f9ea);

      // Raked dunes, scattered shingle and broken low-tide combs.
      rect(ROW.dune, x, y, width + 3, 1, n % 2 ? 0xdfdacd : 0xf9f8f2);
      rect(ROW.dune, x + width + 2, y + 1, 3, 1, 0xf6f4ee);
      rect(ROW.sand, x, y, width, 1, n % 2 ? 0xded7d0 : 0xf6f4ef);
      rect(ROW.sand, x + width, y + 1, 2, tuft, n % 3 ? 0xcfc7bf : 0xfefefc);
      rect(ROW.tide, x, y, width, 2, 0xdedcd9);
      rect(ROW.tide, x - 2, y + 1, width + 1, 1, 0xf5f4f1);
      if (n < 7) {
        const ripple = n % 3 ? 0x307981 : 0x408e93;
        rect(ROW.water, x, y, width, 1, ripple);
        rect(ROW.foam, x, y, width, 1, ripple);
      }
      rect(ROW.snow, x, y, width - 1, 2, n % 3 ? 0xdbe2e6 : 0xf7f5ef);
      // Split ledges, sunlit scree and long slate fractures.
      rect(ROW.rock, x, y, width + 3, 2, n % 2 ? 0xcfd1d6 : 0xfdfcf8);
      rect(ROW.rock, x + 2, y + 2, width, 2, n % 2 ? 0xdfe0e4 : 0xf6f5f3);
      rect(ROW.chips, x, y, 2 + tuft, 3, 0xcdd0d5);
      rect(ROW.chips, x + 1, y + 2, 3 + tuft, 2, 0xfefcf5);
      rect(ROW.shale, x, y, width + 2, 1, 0xc7cbd3);
      rect(ROW.shale, x + width, y + 1, 4, 1, 0xc7cbd3);
      rect(ROW.shale, x + 2, y + 1, width - 2, 1, 0xf8f7f6);
      rect(ROW.soil, x, y, width, 2, n % 2 ? 0xb1936d : 0xd3ba89);
    }
    // This edge of the tile faces the beach. Leave gaps between wavelets.
    if (v % 4) {
      const x = 2 + v, y = 1 + v % 3;
      rect(ROW.foam, x - 2, y, 11, 2, 0x66afb0);
      rect(ROW.foam, x, y, 6 + v % 4, 1, 0xb1dad1);
      rect(ROW.foam, x + 12, y + 1, 4, 1, 0x8cc8c4);
    }
    // Crop the cap to a quarter cell; the shade breaks up its lower edge.
    for (let x = 0; x < TILE; x += 4) {
      rect(ROW.turf, x, 0, 4, 5 + roll(3), 0xcbd2cd);
      rect(ROW.turf, x, 0, 4, 3, 0xdde1d9);
      rect(ROW.drift, x, 0, 4, 5 + roll(3), 0xa9bdc9);
      rect(ROW.drift, x, 0, 4, 3, 0xdadfe1);
    }
  }
  const map = new THREE.DataTexture(data, w, h);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.NearestMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

// Drift across the steps, not along the contour. Use floor rather than
// truncation so the same oblique patches continue west and north of zero.
function drift(x, z) {
  const u = x / 6 + z / 14, v = z / 4 - x / 9;
  const i = Math.floor(u), j = Math.floor(v);
  const a = hash(i, j, 73), b = hash(i, j + 1, 73);
  const north = a + (hash(i + 1, j, 73) - a) * (u - i);
  const south = b + (hash(i + 1, j + 1, 73) - b) * (u - i);
  return 2 * (north + (south - north) * (v - j)) - 1;
}

function ramp(stops, t) {
  const n = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(n));
  return new THREE.Color().lerpColors(stops[i], stops[i + 1], n - i);
}

// Keep the chosen brush separate from the physical row: the latter still
// decides which walls, turf lips, foam edges and soil bands get emitted.
function surface(brush, i, row, site, x, y, z) {
  brush[i] = row;
  if (row === ROW.snow) return snow;
  if (row !== ROW.grass && row !== ROW.rock && row !== ROW.sand) return null;

  const patch = drift(x, z), moisture = site?.moisture ?? 0.5;
  const high = Math.max(0, Math.min(1, (y - 4) / 9));
  if (row === ROW.grass) {
    const soil = site?.soil;
    const green = (site?.green ?? 1 / 3) + 0.08 * patch + 0.11 * (moisture - 0.5)
      + (soil === 'sand' ? -0.1 : soil === 'peat' ? 0.1 : 0);
    brush[i] = green < 0.31 ? ROW.straw : green > 0.64 ? ROW.rush : ROW.grass;
    const turf = ramp(greens, green);
    return turf.lerp(soil === 'scree' ? heath : alpine, high * 0.54);
  }
  if (row === ROW.rock) {
    const wear = moisture + patch * 0.35 - high * 0.32;
    brush[i] = wear < 0.34 ? ROW.chips : wear > 0.59 ? ROW.shale : ROW.rock;
    return ramp(stone[site?.geology] ?? stone.slate, wear);
  }
  // The site's moisture already rises within three cells of water.
  // Low sand holds a broader band of damp colour below the dry berm.
  const wet = (moisture - 0.32) * 1.4 + 0.29 * patch - y * 0.55;
  brush[i] = wet < 0.3 ? ROW.dune : wet > 0.65 ? ROW.tide : ROW.sand;
  return ramp(sand, wet);
}

function chunkGeometry(district, left, back) {
  // A one-cell apron keeps contact shading and risers independent of which
  // neighbours are already loaded. Sample at centres, including west of 0.
  const stride = CHUNK + 2, heights = new Float32Array(stride * stride);
  const rows = new Uint8Array(heights.length), sites = new Array(heights.length);
  const variants = new Uint8Array(heights.length), brush = new Uint8Array(heights.length);
  const tones = new Array(heights.length), reach = new Float32Array(heights.length);
  const decks = new Map();
  let min = Infinity, max = -Infinity;
  for (let z = -1; z <= CHUNK; z++) for (let x = -1; x <= CHUNK; x++) {
    const i = (z + 1) * stride + x + 1, cx = left + x + 0.5, cz = back + z + 0.5;
    const top = district.site?.(cx, cz);
    // Draw the continuous river and banks first, with a second thin
    // surface above them. The pier still uses its original solid fascia.
    const site = top?.below ?? top;
    if (top?.bridge) decks.set(i, top.bridge);
    const y = site?.y ?? district.height(cx, cz);
    sites[i] = site;
    heights[i] = y;
    rows[i] = ROW[top?.below?.surface ?? district.ground(cx, cz)];
    tones[i] = surface(brush, i, rows[i], site, left + x, y, back + z);
    reach[i] = 0.14 + 0.15 * hash(left + x, back + z, 391);
    min = Math.min(min, y);
    max = Math.max(max, top?.y ?? y);
  }

  // Count and emit the same bands. Crop each at the neighbouring floor,
  // keeping the soil/stone contact at one depth on all sides of a column.
  function walls(emit) {
    function side(i, floor, x, z, nx, nz) {
      const row = rows[i], site = sites[i];
      let y = heights[i];
      const bare = row === ROW.rock || site?.soil === 'bare';
      const rock = bare ? y : y - (site?.depth ?? (row === ROW.snow ? 0 : 1));
      if (row === ROW.water || row === ROW.plank) {
        emit(y, floor, row, i, x, z, nx, nz, floor);
        return;
      }
      if ((row === ROW.grass && rock < y) || row === ROW.snow) {
        const base = Math.max(floor, y - 0.25, row === ROW.grass ? rock : floor);
        emit(y, base, row === ROW.grass ? ROW.turf : ROW.drift, i, x, z, nx, nz, floor);
        y = base;
      }
      if (y > rock && y > floor) {
        const base = Math.max(floor, rock);
        emit(y, base, row === ROW.sand ? ROW.sand : ROW.soil, i, x, z, nx, nz, floor);
        y = base;
      }
      if (y > floor) emit(y, floor, ROW.rock, i, x, z, nx, nz, floor);
    }

    for (let z = 0; z < CHUNK; z++) for (let x = 0; x < CHUNK; x++) {
      const i = (z + 1) * stride + x + 1, y = heights[i];
      if (y > heights[i - stride]) side(i, heights[i - stride], x, z, 0, -1);
      if (y > heights[i + 1]) side(i, heights[i + 1], x + 1, z, 1, 0);
      if (y > heights[i + stride]) side(i, heights[i + stride], x + 1, z + 1, 0, 1);
      if (y > heights[i - 1]) side(i, heights[i - 1], x, z + 1, -1, 0);
    }
    boards((i, x, z, { y }) => {
      function edge(other, u, v, nx, nz) {
        if (decks.has(other) || heights[other] >= y) return;
        const base = Math.max(y - 0.1875, heights[other]);
        emit(y, base, ROW.plank, i, u, v, nx, nz, base);
      }
      edge(i - stride, x, z, 0, -1);
      edge(i + 1, x + 1, z, 1, 0);
      edge(i + stride, x + 1, z + 1, 0, 1);
      edge(i - 1, x, z + 1, -1, 0);
    });
  }

  function boards(emit) {
    for (const [i, bridge] of decks) {
      const x = i % stride - 1, z = Math.floor(i / stride) - 1;
      if (x < 0 || x >= CHUNK || z < 0 || z >= CHUNK) continue;
      emit(i, x, z, bridge);
    }
  }

  // Size the typed buffers once. Long cliffs use one texture repeat per cell.
  let faces = CHUNK * CHUNK;
  boards(() => { faces++; });
  walls((y, base) => { faces += Math.ceil(y - base); });
  const positions = new Float32Array(faces * 12), uv = new Float32Array(faces * 8);
  const normals = new Int8Array(faces * 12), colors = new Uint8Array(faces * 12);
  const indices = faces * 4 >= 65535 ? new Uint32Array(faces * 6) : new Uint16Array(faces * 6);
  let vertex = 0, index = 0;

  // The four cells sharing a corner lend it colour, with uneven reach so
  // tongues of one brush break through the next. Never smudge a road, a
  // waterline or a high cliff. Leave room for the centre's own pigment.
  const corner = new THREE.Color();
  function borrow(i, other) {
    const from = tones[other], rise = Math.abs(heights[other] - heights[i]);
    if (!from || rise > 0.5) return;
    const weight = rows[i] === rows[other] ? 0.04 : reach[other] * (1 - rise);
    const base = tones[i];
    corner.r += (from.r - base.r) * weight;
    corner.g += (from.g - base.g) * weight;
    corner.b += (from.b - base.b) * weight;
  }

  function wall(i, row) {
    if (row === ROW.turf || row === ROW.sand || (row === ROW.rock && rows[i] === ROW.rock)) return tones[i];
    if (row === ROW.rock) return (stone[sites[i]?.geology] ?? stone.slate)[1];
    if (row === ROW.soil) return earth[sites[i]?.soil] ?? earth.loam;
    return WHITE;
  }

  function point(x, y, z, nx, ny, nz, u, v, shade, color) {
    const j = vertex * 3;
    positions[j] = x; positions[j + 1] = y; positions[j + 2] = z;
    normals[j] = nx * 127; normals[j + 1] = ny * 127; normals[j + 2] = nz * 127;
    colors[j] = shade * color.r; colors[j + 1] = shade * color.g; colors[j + 2] = shade * color.b;
    uv[vertex * 2] = u / VARIANTS; uv[vertex * 2 + 1] = v / ROWS;
    vertex++;
  }

  function quad() {
    const i = vertex - 4;
    indices[index++] = i; indices[index++] = i + 1; indices[index++] = i + 2;
    indices[index++] = i; indices[index++] = i + 2; indices[index++] = i + 3;
  }

  function band(y, base, row, i, x, z, nx, nz, floor) {
    const color = wall(i, row), u = variants[i];
    if (row === rows[i]) row = brush[i];
    for (; y > base; y--) {
      const end = Math.max(base, y - 1), v = row + y - end;
      const bottom = end === floor ? 184 : 255;
      point(x, y, z, nx, 0, nz, u, row, 255, color);
      point(x - nz, y, z + nx, nx, 0, nz, u + 1, row, 255, color);
      point(x - nz, end, z + nx, nx, 0, nz, u + 1, v, bottom, color);
      point(x, end, z, nx, 0, nz, u, v, bottom, color);
      quad();
    }
  }

  function shade(light, i, dx, dz) {
    const y = heights[i], a = i + dx, b = i + dz, diagonal = i + dx + dz;
    // Damp sand at the waterline and contact darkening beneath risers.
    if (rows[i] === ROW.sand && (rows[a] === ROW.water || rows[b] === ROW.water || rows[diagonal] === ROW.water)) {
      light *= 0.68;
    }
    const rise = Math.max(0, heights[a] - y, heights[b] - y, (heights[diagonal] - y) * 0.5);
    return light - Math.min(65, rise * 100);
  }

  // NW, SW, SE, NE; rotating UVs never moves the contact shade.
  const dx = [0, 0, 1, 1], dz = [0, 1, 1, 0];
  for (let z = 0; z < CHUNK; z++) for (let x = 0; x < CHUNK; x++) {
    const i = (z + 1) * stride + x + 1, y = heights[i];
    const variation = hash(left + x, back + z) * VARIANTS, u = Math.floor(variation);
    variants[i] = u;
    let row = brush[i], turn = 0;
    let light = 255 - (variation - u) * 14;
    if (rows[i] === ROW.grass) light = 255;
    if (row === ROW.water) {
      // Broad, quiet swells. Only turn the foam edge towards a sandy bank.
      light = 245 + 6 * Math.sin((left + x) / 8 + (back + z) / 5) + 4 * Math.cos((back + z) / 3);
      const shore = rows[i - stride] === ROW.sand ? 0 : rows[i + 1] === ROW.sand ? 1
        : rows[i + stride] === ROW.sand ? 2 : rows[i - 1] === ROW.sand ? 3 : -1;
      if (shore >= 0) { row = ROW.foam; turn = shore; }
    }
    for (let j = 0; j < 4; j++) {
      const k = (j + turn) % 4, sx = dx[j] ? 1 : -1, sz = dz[j] ? stride : -stride;
      if (tones[i]) {
        corner.copy(tones[i]);
        borrow(i, i + sx);
        borrow(i, i + sz);
        borrow(i, i + sx + sz);
      }
      point(x + dx[j], y, z + dz[j], 0, 1, 0, u + dx[k], row + dz[k],
        shade(light, i, sx, sz), tones[i] ? corner : WHITE);
    }
    quad();
  }
  boards((i, x, z, bridge) => {
    const turn = bridge.axis === 'x' ? 1 : 0;
    for (let j = 0; j < 4; j++) {
      const k = (j + turn) % 4;
      point(x + dx[j], bridge.y, z + dz[j], 0, 1, 0, variants[i] + dx[k], ROW.plank + dz[k], 252, WHITE);
    }
    quad();
  });
  walls(band);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3, true));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  // The apron also bounds the lowest foot of any exposed wall.
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3(0, min, 0), new THREE.Vector3(CHUNK, max, CHUNK));
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
  return geometry;
}

export function createTerrain(scene, district) {
  const material = new THREE.MeshLambertMaterial({ map: atlas(), vertexColors: true });
  const chunks = new Map(), picker = new THREE.Raycaster();
  let centerX = Infinity, centerZ = Infinity;

  function remove(key, mesh) {
    chunks.delete(key);
    scene.remove(mesh);
    mesh.geometry.dispose();
  }

  function follow(x, z) {
    if ((x - centerX) ** 2 + (z - centerZ) ** 2 < STEP ** 2) return;
    centerX = x; centerZ = z;
    function distanceSq(left, back) {
      const dx = Math.max(left - x, x - left - CHUNK, 0), dz = Math.max(back - z, z - back - CHUNK, 0);
      return dx * dx + dz * dz;
    }

    // A little slack on eviction keeps pacing back and forth cheap.
    for (const [key, mesh] of chunks) {
      if (distanceSq(mesh.position.x, mesh.position.z) > (RADIUS + STEP) ** 2) remove(key, mesh);
    }
    for (let back = Math.floor((z - RADIUS) / CHUNK) * CHUNK; back <= z + RADIUS; back += CHUNK) {
      for (let left = Math.floor((x - RADIUS) / CHUNK) * CHUNK; left <= x + RADIUS; left += CHUNK) {
        const key = `${left},${back}`;
        if (chunks.has(key) || distanceSq(left, back) > RADIUS ** 2) continue;
        const mesh = new THREE.Mesh(chunkGeometry(district, left, back), material);
        mesh.position.set(left, 0, back);
        mesh.castShadow = mesh.receiveShadow = true;
        scene.add(mesh);
        mesh.updateMatrixWorld();
        chunks.set(key, mesh);
      }
    }
  }

  function pick(raycaster) {
    // Art clips its picks to the previous ground hit. Keep a separate ray so
    // that limit never carries over, and only intersect this terrain.
    picker.ray.copy(raycaster.ray);
    picker.near = raycaster.near;
    const hit = picker.intersectObjects([...chunks.values()], false)[0];
    if (!hit) return null;
    const { x, y, z } = hit.point;
    return { x, y, z, t: hit.distance };
  }

  function dispose() {
    for (const [key, mesh] of chunks) remove(key, mesh);
    material.map.dispose();
    material.dispose();
  }

  return { follow, pick, dispose };
}
