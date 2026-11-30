// Frozen peak (Jan-Mar) palette ramps, [highlight, base, mid, shadow, outline]: the colours of the season's raid bosses, night (dark) values.
// Shared by the voxel bosses (src/voxel/bosses/lib/glacier.js) and the home trophies (src/home/art/lib/trophies.js).
import { RAMPS as BASE_RAMPS } from '../../pixel/engine.js';

const BRAMPS = {
  dark: {
    gI1: ['#a8dcf6', '#5aa4d8', '#4282c0', '#2e62a0', '#0a1c44'], gI2: ['#7cc0ec', '#4282c0', '#3468a8', '#264c88', '#0a1c44'], gI3: ['#ffffff', '#e4f8ff', '#b8e6fa', '#88c4e8', '#0e2850'],
    gLion: ['#ffffff', '#e8f4ff', '#c0d8f4', '#90b0dc', '#101e44'], gLion2: ['#f0f8ff', '#cfe2f8', '#a8c4ec', '#7c9ccc', '#101e44'],
    gScale: ['#d8fff4', '#5ccfc0', '#38a4b0', '#267a94', '#061c3c'], gScale2: ['#bff4ec', '#46b8b0', '#2e909e', '#1e6684', '#061c3c'],
    gLake: ['#b4e4ff', '#68b4e4', '#4c8cc8', '#3466a4', '#0a1c44'], gLake2: ['#d8f2ff', '#a4d4f4', '#78b0e4', '#5088c4', '#0a1c44'], gHole: ['#2a5490', '#122a58', '#122a58', '#0a1a3c', '#040a1c'],
    gSnowB: ['#d4e6ff', '#a4c0ec', '#86a6dc', '#6486c0', '#1c3866'], gDais: ['#cfe6ff', '#9ab8e0', '#7a9ac8', '#5a78a8', '#0a1a3c'],
  }
};
const EXTRA = { // beaten-state ramps
  dark: { gLionX: ['#ffffff', '#e8f4ff', '#c0d8f4', '#90b0dc', '#101e44'], gLion2X: ['#f0f8ff', '#cfe2f8', '#a8c4ec', '#7c9ccc', '#101e44'], gManeX: ['#e0faff', '#9ee4f8', '#62bee4', '#3e90c4', '#0e2a52'] }
};
export const RAMPS = Object.assign({}, BASE_RAMPS, 
{
  gcoat: ['#a8dce0', '#4f94a4', '#3c7a8e', '#2a566c', '#0c1c2c'],       // Ben: teal parka
  gcoat2: ['#b4e4e8', '#5aa0b0', '#448498', '#305e74', '#0c1c2c'],
  gapron: ['#c08c58', '#94623e', '#74492c', '#52321e', '#1e120c'],
  gscarfO: ['#ffc08a', '#f0742e', '#c85018', '#903412', '#2a0e04'],
  gscarfB: ['#ecfbff', '#98ddf4', '#62b4d8', '#3e86ac', '#0c2a40'],
  gscarfC: ['#ffffff', '#f4ecd8', '#d8ccae', '#b0a07c', '#3a2c1c'],
  gfur: ['#ffffff', '#f2f8ff', '#d2e2f4', '#a4bcdc', '#1c2a44'],
  gpants: ['#7a86a0', '#566082', '#434c6c', '#313852', '#0a0c18'],
  gboot: ['#8a6a54', '#5e4332', '#483224', '#2c1e16', '#0c0806'],
  gstrap: ['#a8764a', '#7a4e30', '#5e3c24', '#40281a', '#1e120c'],
  gzrobe: ['#8ea0ff', '#4a58c8', '#3a46a4', '#283078', '#0c1030'],
  gzrobe2: ['#9aaaff', '#5462d2', '#424eae', '#2e387e', '#0c1030'],
  getunic: ['#a8c4ff', '#4a74cc', '#385cac', '#26407c', '#0b1428'],
  getunic2: ['#b4ccff', '#5680d8', '#4064b8', '#2c4884', '#0b1428'],
  gstaff: ['#b88a58', '#8a6038', '#6c4826', '#4a3018', '#1e120c'],
  gice: ['#ffffff', '#c4f6ff', '#74d8f0', '#3a9ccc', '#0c2a50'],
  gplatN: ['#e8f2ff', '#b9d0f0', '#8fb0e0', '#6486c0', '#0a1630'],
  gplatNi: ['#8fd8f0', '#4aa4d8', '#3478b8', '#25589a', '#0a1630'],
  gplatD: ['#ffffff', '#f4faff', '#d7e8fa', '#a9c6e8', '#27406e'],
  gplatDi: ['#d8f4ff', '#96d4f4', '#62a8e2', '#3e78bc', '#27406e'],
  // The Echo, frost wraith. N = night (pale), D = day (deeper blue), X = fainted (grey-blue)
  gcloakN: ['#ffffff', '#dcefff', '#a8caee', '#6e96ce', '#101c46'],
  gcloak2N: ['#c4dcfa', '#8cb4e6', '#6a90ca', '#4a6aa0', '#101c46'],
  gcloakD: ['#e2f2ff', '#86aee6', '#5c88ca', '#406aae', '#0a1640'],
  gcloak2D: ['#b4d0f6', '#6894d6', '#4a74b8', '#33528f', '#0a1640'],
  gcloakX: ['#d4deee', '#9aabc8', '#7a8fb2', '#5a7098', '#18264a'],
  gcloak2X: ['#b8c6dc', '#8296b8', '#667ca2', '#4a6086', '#18264a'],
  gvoid: ['#16264e', '#080e28', '#080e28', '#040716', '#000000'],
  gvoidX: ['#34466c', '#26365a', '#26365a', '#1a2744', '#0c1428'],
  gcrack: ['#0a1236', '#0a1236', '#0a1236', '#0a1236', '#0a1236'],
},
{
  gBeard: ['#ffffff', '#f4fbff', '#d4ecfa', '#a8cce8', '#20406e'], gRock: ['#b4b0c0', '#7e7a92', '#625e78', '#48445c', '#14121e'],
  gMane: ['#e0faff', '#9ee4f8', '#62bee4', '#3e90c4', '#0e2a52'], gWing: ['#ffffff', '#c8f4ff', '#84d6ee', '#46a0cc', '#0e2c58'], gWingX: ['#c8e4f4', '#8cbcdc', '#6a98c4', '#4c76a4', '#14284c'],
  gBelly: ['#ffffff', '#e8fff8', '#c0eee0', '#90ccc4', '#0a2a48'], gFroz: ['#d8f6ff', '#3c9cb8', '#2c7a9c', '#1e5a84', '#08203e'], gFroz2: ['#ffffff', '#9ad8ee', '#6cb4d4', '#4890b8', '#08203e'],
},
BRAMPS.dark, EXTRA.dark);
