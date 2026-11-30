// Volcanic cavern (Jul-Sep) palette ramps, [highlight, base, mid, shadow, outline]: the colours of the season's raid bosses.
// Shared by the voxel bosses (src/voxel/bosses/lib/volcano.js) and the home trophies (src/home/art/lib/trophies.js).
import { RAMPS as BASE_RAMPS } from '../../pixel/engine.js';

export const RAMPS = Object.assign({}, BASE_RAMPS, {
  rock: ['#7a6068', '#54424e', '#3e303b', '#2b202b', '#0c070d'],
  soot: ['#6a565c', '#42343c', '#33272f', '#241a22', '#08040a'],
  lava: ['#fff6b0', '#ffc23a', '#ff8a1f', '#d0480e', '#3a0c04'],
  scarf: ['#ffc07a', '#f08a2a', '#c4601a', '#8a3c10', '#2a1204'],
  bronze: ['#ffd69a', '#d89a4a', '#a8682a', '#6e4018', '#241006'],
  indigo: ['#8a96f0', '#4a54c0', '#38409a', '#262c70', '#0a0c2a'],
  indigo2: ['#aab4ff', '#6470e0', '#4c58bc', '#343c90', '#0a0c2a'],
  tunic2: ['#c0d2ff', '#5a7ed0', '#4466ac', '#2e4a82', '#0b1428'],
  voidd: ['#2a1630', '#120818', '#120818', '#080410', '#000000'],
});
Object.assign(RAMPS, {
  fireO: ['#ffb060', '#f0501a', '#c83410', '#8a1c08', '#2a0602'],
  fireOd: ['#a85a3a', '#7a2c14', '#5a1c0c', '#3c1006', '#120402'],
  fireI: ['#ffffff', '#fff4b0', '#ffd860', '#ffb02e', '#a85a10'],
  fireId: ['#e8d8b0', '#d8b878', '#b88848', '#885a28', '#30180a'],
  lavaD: ['#b8845a', '#8e3c16', '#6a280e', '#4a1a08', '#160804'],
  gem: ['#ffd0d6', '#ff3050', '#c81234', '#860a22', '#2a0410'],
  gemD: ['#6e6670', '#463e4a', '#38323c', '#2a262e', '#0a080c'],
  cool: ['#d4cedc', '#a8a2b4', '#837d8f', '#5c5468', '#14101a'],
  coolD: ['#a8a2b4', '#7a7486', '#615b6d', '#443d51', '#100c14'],
  scale: ['#e8601c', '#a82c0c', '#7e1c08', '#521004', '#1a0402'],
  wingM: ['#ff9040', '#dc3e0e', '#aa280a', '#701404', '#240602'],
  obs: ['#7a6a8e', '#463a58', '#32283f', '#201830', '#07040c'],
  belly: ['#ffe48a', '#ffac30', '#e8741a', '#b04010', '#3a0c04'],
  ash: ['#d4c6c8', '#a0929a', '#7c707c', '#564c5c', '#1a121c'],
  cinder: ['#8a7a82', '#54464e', '#3e323a', '#2a2128', '#0c070c'],
  bone: ['#f6e8d0', '#d4bc98', '#ac906a', '#72583a', '#241608'],
});
