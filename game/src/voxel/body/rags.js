// Shared shapes and colours of the five rag items (items/rag-*.js), so the tunic, rope belt and trousers agree where
// the body is. Not an item module (it lives here, because every .js file in items/ is a registry entry).
// Colours are the 2D art's true hex values (assets/body/materials.js): burlap, rag, sack, rope, patches.
import { sdBox, grow } from './space.js';
import { neck } from './anatomy.js';

export const BURLAP = '#b49d6e', BURLAP_D = '#8f7a52', BURLAP_L = '#d8c496';
export const RAG = '#908a76', RAG_D = '#726c5a', RAG_L = '#b4ae9a';
export const SACK = '#e0d4b2', SACK_D = '#bfb08c';
export const ROPE = '#c0a064', ROPE_D = '#98783e', ROPE_L = '#e0c890', ROPE_T = '#f0dca4';
export const BLUE = '#7c94b6', RED = '#aa6c5e';
export const THREAD = '#e6d8b0';
export const WOOD = '#a07848', WOOD_D = '#7c5830', WOOD_L = '#c8a070';

export const tri = (u) => Math.abs((((u % 1) + 1) % 1) * 2 - 1); // 1 at integers, 0 at halves

// The tunic's body: a loose box over the torso and hips (x -8..8, y 11..26, z -5..6, chamfered corners), so its sides are
// flat planes (cheap to mesh, clean at game distance). The hem is a row of blocky teeth: 3 voxels wide, 1 high, front and back
// only. A neck hole is cut through the top.
export const tunicBody = sdBox(0, 18.5, 0.5, 7.9, 7.5, 5.4, 1.7);
export const hemY = (x) => 11 + (Math.floor((x + 12) / 3) % 2 === 0 ? 0 : 1);
export const tunic = (x, y, z) => Math.max(tunicBody(x, y, z), Math.abs(z - 0.5) > 4 ? hemY(x) - y : 11 - y, -grow(neck, 0.9)(x, y, z));
// the sleeve: the arm one voxel thicker; it ends at y 20 in front and y 21 behind (a slanted rag edge)
export const sleeve = (s) => { const box = sdBox(s * 9, 23.5, 0, 3, 3.5, 3, 1.3); return (x, y, z) => Math.max(box(x, y, z), (z > 0 ? 19.5 : 20.8) - y); };
