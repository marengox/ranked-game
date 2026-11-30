// Shared by the boss libs: a squarer ellipsoid. A voxel ellipsoid is mostly stair steps; pushing its exponent a little above 2 makes the
// sides flatter and the steps longer, which meshes into far fewer quads (and outline hull quads) and reads cleaner at game distance,
// while it still reads as round. The boss triangle budget (~20k per state, hull included) depends on it: see docs/ranked-game-voxel.md.
// n = 2 is an ellipsoid, 4 a pillowy block, 8 almost a box.
export const softEll = (square) => (cx, cy, cz, rx, ry, rz) => {
  const n = 2 + square;
  return (x, y, z) => Math.abs((x - cx) / rx) ** n + Math.abs((y - cy) / ry) ** n + Math.abs((z - cz) / rz) ** n <= 1;
};
