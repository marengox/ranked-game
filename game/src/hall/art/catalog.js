// Shared hall art: the footprint contract for every interior prop under src/hall/art/<id>.js.
// Same module shape as src/home/art/furniture/*.js: export default { id, build, animate?, light? }, built with
// canvas/sculpt/assemble at VOXEL = 1/32 (32 voxels per cell). Models are centred on their footprint in x and z
// (floor pieces) or stand on the wall plane z = 0 and grow towards +z (wall pieces); ceiling pieces hang below y = 0.
// footprint: [w, d] in cells (wall pieces: [width, height]). height: the tallest voxel the art may reach.
// OWNER: Nitocris (art). Placement, seating, collision and table state belong to the hall runtime.
export const HALL_PROPS = Object.freeze([
  { id: 'poker-table', mount: 'floor', footprint: [2, 2], height: 40, game: 'poker' },
  { id: 'chess-table', mount: 'floor', footprint: [1, 1], height: 40, game: 'chess' },
  { id: 'checkers-table', mount: 'floor', footprint: [1, 1], height: 40, game: 'checkers' },
  { id: 'dice-table', mount: 'floor', footprint: [2, 2], height: 40, game: 'liars-dice' },
  { id: 'map-table', mount: 'floor', footprint: [2, 2], height: 48 },
  { id: 'bar-counter', mount: 'floor', footprint: [3, 1], height: 56 },
  { id: 'bar-back', mount: 'floor', footprint: [3, 1], height: 72 },
  { id: 'grand-hearth', mount: 'floor', footprint: [3, 1], height: 128 },
  { id: 'guild-crest-banner', mount: 'wall', footprint: [1, 2], height: 64 },
  { id: 'hall-chandelier', mount: 'ceiling', footprint: [2, 2], height: 48 },
].map(Object.freeze));
export const hallProp = (id) => HALL_PROPS.find((p) => p.id === id) ?? null;
