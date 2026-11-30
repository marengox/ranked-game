// Shared bits of the rank-reward voxel items (bronze-buckle, silver-greaves, gilded-aegis, platinum-tassets,
// diamond-circlet): the rank colours and the material ramps taken from the 2D art. Not an item module (items/lib/ is not
// read by the registry). Pure (no DOM, no three.js).

// Rank colours, Wood .. Challenger (the same values as TIER in src/assets/icons/index.js)
export const TIER = ['#a0703f', '#a8a39c', '#d8925a', '#cfd6e2', '#f2b632', '#4fd6c0', '#6fb3ff', '#ff5a4a'];

// [highlight, base, mid, shadow, outline] ramps: bronze, platinum and the diamond ramps are assets/body/materials.js's
export const IRON = ['#e0dad2', '#a8a39c', '#7a756e', '#5a554f', '#1c1a18'];   // the Iron rank colour (TIER[1]) as a ramp, from its gem
export const BRONZE = ['#ffcf94', '#d08a48', '#a8642e', '#7a4420', '#2c1608'];
export const PLATINUM = ['#ffffff', '#dfe9f4', '#b4c6dc', '#8499b6', '#1c2838'];
export const SAPPHIRE = ['#d8ecff', '#5ea6ff', '#3a78d8', '#2450a0', '#0a1840'];
export const DIAMOND = ['#ffffff', '#d4f0ff', '#9ad4f4', '#5aa8d8', '#12304a'];

// Is (x, y, z) in the box? (model-space helper for hand-placed details)
export const inBox = (x, y, z, x0, y0, z0, x1, y1, z1) => x >= x0 && x < x1 && y >= y0 && y < y1 && z >= z0 && z < z1;
