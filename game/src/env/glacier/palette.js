// Palettes for the Frozen peak.
// Night = moonlit snowfield, aurora, stars. Day = bright cold sky, sun glare, snow-laden pines.

export const PAL = {
  dark: {
    sky: ['#040818', '#060d22', '#09142e', '#0d1b3a', '#122546', '#193152', '#223f60', '#2e5070'],
    fog: 0x2e5070,
    ground: ['#8aa9da', '#7c9ccf', '#6e8ec2', '#6080b4'], hi: '#a4c0ec', sh: '#5878b6', glint: '#d8f0ff',
    snow: ['#e2f0ff', '#8eaede'], rock: ['#41639e', '#243c6c', '#34538c', '#1b2f58'], rim: '#ffffff',
    leaf: '#165047', leafL: '#1f6a5c', leafD: '#0f3a38', pSnowL: '#d4e6ff', pSnowD: '#86a6dc', trunk: '#3a2a30', trunkD: '#241a22',
    crystal: { l: '#9cf0ff', m: '#4cc4ec', d: '#2478b8', h: '#ffffff' },
    ice: ['#d8f2ff', '#7fd8f4', '#3a98d0', '#2a5196', '#06204a'], fallL: '#7fd8f4', fallD: '#3a98d0',
    // podium + dais: dark ice-stone with a bright frosted rim. [frost, rim-hi, base, mid, shadow, outline, top]
    slate: ['#f4faff', '#9fd0ff', '#1f3a78', '#182f64', '#10244e', '#060e24', '#2c4f92'],
    warm: ['#fff2e0', '#f0cfa0', '#92705a', '#7a5c4b', '#5e463a', '#22140e', '#a07c66'],
    ink: 0x050e24, trackC: '#3e5c98',
  },
  light: {
    sky: ['#2a74d4', '#3684e0', '#4a98ec', '#60aef4', '#7ac2f8', '#98d4fb', '#b8e4fd', '#d8f2ff'],
    fog: 0xcde8fb,
    ground: ['#f8fcff', '#eaf4ff', '#d6e6fa', '#bfd6f2'], hi: '#ffffff', sh: '#9cc0ea', glint: '#ffffff',
    snow: ['#ffffff', '#bcd6f6'], rock: ['#5f8cc4', '#3c64a6', '#4f7cb8', '#2f5190'], rim: '#ffffff',
    leaf: '#2a8c58', leafL: '#3aa86a', leafD: '#1d6a46', pSnowL: '#ffffff', pSnowD: '#c4dcf6', trunk: '#7a5030', trunkD: '#52341e',
    crystal: { l: '#d8f8ff', m: '#8ad8f4', d: '#4a9ad8', h: '#ffffff' },
    ice: ['#ffffff', '#c4f0ff', '#7cc4ec', '#4a82c6', '#1a4a8c'], fallL: '#c4f0ff', fallD: '#7cc4ec',
    slate: ['#ffffff', '#c4e0fa', '#4a78b6', '#3c66a2', '#2c4f84', '#12284a', '#5486c4'],
    warm: ['#ffffff', '#ecd6b8', '#8f6e54', '#785b45', '#5b4433', '#24180f', '#a07f61'],
    ink: 0x1c3c70, trackC: '#7ea8dc',
  },
};
