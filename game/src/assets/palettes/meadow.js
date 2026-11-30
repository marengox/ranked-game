// Meadow route (Apr-Jun) palette ramps, [highlight, base, mid, shadow, outline]: the colours of the season's raid bosses.
// Shared by the voxel bosses (src/voxel/bosses/lib/meadow.js) and the home trophies (src/home/art/lib/trophies.js).
import { RAMPS as BASE_RAMPS } from '../../pixel/engine.js';

export const RAMPS = Object.assign({}, BASE_RAMPS, {
  mist: ['#ffffff', '#eef8f2', '#cfe6dc', '#9cc3b8', '#1d3b36'],
  mistH: ['#f2f8f5', '#d9e9e1', '#b7d0c6', '#84a89d', '#1d3b36'],
  mistF: ['#eaf3ee', '#cfe2d8', '#aecbbf', '#7fa398', '#1d3b36'],
  fold: ['#cfe6dc', '#b4d3c8', '#9cc3b8', '#7fa89d', '#1d3b36'],
  hollow: ['#2c4a44', '#10241f', '#10241f', '#08140f', '#04100c'],
  leafy: ['#c4f59a', '#62c25a', '#43a24a', '#2c7a38', '#10301a'],
  wood: ['#d9aa6a', '#b07c44', '#8c5c30', '#6a4220', '#2e1a0c'],
  bloom: ['#ffffff', '#ffc4dc', '#ff9ec4', '#d8689a', '#5a1f3a'],
},
{
  kr: ['#a8ecd0', '#46b89c', '#2f9490', '#1e6670', '#082a30'],
  kr2: ['#c4f4de', '#62d0ae', '#40a898', '#2a7a80', '#082a30'],
  kr3: ['#8ad8c0', '#348e86', '#26706e', '#184a54', '#082a30'],
  krd: ['#2a8a84', '#1b6068', '#1b6068', '#124048', '#061c22'],
  eyew: ['#ffffff', '#f8fcff', '#d6e6f0', '#a4bccb', '#1a2a38'],
  iris: ['#fff2a8', '#ffb838', '#e08a1c', '#a05010', '#2e1604'],
  pup: ['#2a2a40', '#0c0c18', '#0c0c18', '#000000', '#000000'],
  rift: ['#1a1238', '#0a0818', '#0a0818', '#04030c', '#04030c'],
  rim: ['#ffffff', '#efe0ff', '#c8a4f6', '#7c52c0', '#1c0c3c'],
  rock: ['#dde1d2', '#aab19e', '#838b77', '#5a6254', '#1c2018'],
  rock2: ['#cfd4c2', '#98a08c', '#747c6a', '#4e564a', '#1c2018'],
  hedge: ['#86cc66', '#3f9440', '#2e7234', '#1e4e26', '#0a2010'],
  hedge2: ['#6cb454', '#357e38', '#27602e', '#1a4222', '#0a2010'],
  lamp: ['#fff8d0', '#ffd460', '#e8a030', '#a86818', '#3a2008'],
  lampd: ['#a07838', '#6a4a20', '#5a3c18', '#3a2810', '#1e1408'],
  sprout: ['#d4ff9e', '#8ede5e', '#58b43e', '#368028', '#10300c'],
},
{ viris: ['#f0d8ff', '#a858ff', '#7a2cd0', '#4a1490', '#1a0640'], bloomR: ['#ffd0c0', '#ff6a4a', '#d84030', '#9a2418', '#3a0c08'] });
