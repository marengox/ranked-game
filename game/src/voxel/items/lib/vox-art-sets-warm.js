// Shared palettes and helpers for the voxel versions of the two warm-season Rare sets: Wildbloom (meadow) and Emberforged
// (volcano). Colours are the 2D art's true hex values (assets/items/lib/art-sets-warm.js); drawing happens in MODEL space
// (body/space.js frames), so the same shapes line up across bones. Not an item module: the registry reads top-level files only.
import { boneFrame } from '../../body/space.js';

// ---- Wildbloom: meadow greens, cream linen, pink and white blooms with sun-yellow hearts ----
export const WILD = Object.freeze({
  leaf: ['#c4f59a', '#62c25a', '#43a24a', '#2c7a38', '#10301a'],
  deep: ['#8fdc78', '#3f9a55', '#2e7c45', '#205c38', '#0a2414'],
  sage: ['#e4f2b0', '#aacc6c', '#82a850', '#5a7e38', '#1c3012'],
  bloom: ['#ffffff', '#ffc4dc', '#ff9ec4', '#d8689a', '#5a1f3a'],
  daisy: ['#ffffff', '#fffbe8', '#efe6c8', '#c8bb98', '#4a3a20'],
  sun: ['#fff6a8', '#ffd34d', '#f0b030', '#b87818', '#3a2408'],
  violet: ['#f0e0ff', '#c9a0ff', '#9a6ee0', '#6444a8', '#241040'],
  reed: ['#fcf2c4', '#ecd28c', '#d2b068', '#a88848', '#3a2a10'],
  reed2: ['#f0e4b0', '#d8bc78', '#b89a58', '#8c7238', '#34260c'],
  trim: ['#fffaf0', '#efe2c4', '#d8c69e', '#b09c74', '#3a2c1c'],
  vest: ['#b4ec8c', '#54b45a', '#3c964a', '#286c3a', '#0e2c18'],
  vest2: ['#9ee07c', '#46a24e', '#348640', '#245f34', '#0a2814'],
  shirt: ['#fffaf0', '#f0e6cc', '#d4c8a8', '#b0a484', '#2e2a1c'],
  cord: ['#d4e09c', '#a2b66c', '#80964e', '#5e7438', '#1e2a12'],
  grass: ['#a8e070', '#7cc04c', '#5a9a3c', '#4a8434', '#143010'],
});

// ---- Emberforged: soot-black iron and cloth, obsidian, bronze rivets, lava ----
export const FORGE = Object.freeze({
  forge: ['#6a6470', '#3a3640', '#2a262e', '#1a171e', '#060507'],
  plate: ['#8a8490', '#4c4650', '#38333c', '#242028', '#060507'],
  obsid: ['#9a8aa8', '#3a2c46', '#291f34', '#190f22', '#06030a'],
  hot: ['#ffd69a', '#d89a4a', '#a8682a', '#6e4018', '#241006'],   // bronze rivets
  cloth: ['#4a3a44', '#2e242e', '#231b24', '#171117', '#08050a'],
  magma: ['#fff0a0', '#ffc23a', '#ff8a1f', '#d0480e', '#3a0c04'],
  ember: ['#ffe27a', '#ff9a2a', '#e0620f', '#a8340a', '#3a0c04'],
  visor: ['#2a2030', '#0e0914', '#0c0811', '#07040b', '#000000'],
  // lighter metal than FORGE's plates (as the 2D art does), so the lames read as metal and not as a dark block
  steel: ['#d2cade', '#8a8396', '#645e72', '#403b4c', '#08060a'],
  steel2: ['#c8bed6', '#7a7288', '#58526a', '#3a3548', '#08060a'],
  amethyst: ['#c4aedc', '#7a5e98', '#563f72', '#372549', '#06030a'],
});

export const frame = boneFrame;
// 1 at integers, 0 at halves: a triangle wave, for teeth along a hem
export const tri = (u) => Math.abs((((u % 1) + 1) % 1) * 2 - 1);
// the modulo that stays positive
export const mod = (a, n) => ((a % n) + n) % n;
// the azimuth of a model point round the head's axis: 0 = front (+z), positive towards +x (the character's left)
export const azimuth = (x, z) => Math.atan2(x, z - 0.5);
