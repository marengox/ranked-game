import { sprite } from '../../assets/icons/ui.js';
import { svg } from '../../pixel/engine.js';

export function node(tag, cls, text = '') {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}

export function action(label, run) {
  const button = node('button', 'ib va-action', label);
  button.type = 'button';
  button.addEventListener('click', run);
  return button;
}

export function status(text) {
  const el = node('div', 'va-status', text);
  el.setAttribute('role', 'status');
  return el;
}

// Only authored sprite pixels enter the SVG, never venue or player strings.
const palette = {
  W: '#fff0c4', Y: '#ffca49', O: '#ed8531', D: '#b34924', B: '#8a4c2b',
  R: '#ef5439', A: '#ab283b', L: '#beda47', G: '#49864a',
  S: '#b8d5e4', T: '#5987a2', U: '#36547b',
};
const art = {
  float: ['...W...', '...R...', '..WRR..', '.WRRRA.', '.RRRAA.', '.WWWSS.', '..SST..', '...U...'],
  fish: ['.....T.....', '....TSST...', 'T..SWWSST..', 'STSSSSSSSST', '.TYYWWWUWWS', 'TTTTOYYYYO.', 'U...TTTT...', '.....U.....'],
  shoe: ['WS......WS', 'WS......WS', 'ST......ST', 'WS......WS', 'ST......ST', 'WS......WS', '.WS....WS.', '.TWS..WST.', '..TSSSST..', '...UTTU...'],
  bell: ['....Y....', '...OOO...', '..WYYYO..', '.WYYYOOO.', '.WYYYOOO.', '.YYYYOOO.', 'YYYYYYOOO', 'OOOOOOOOD', '....Y....'],
  Apple: ['.....BGG.', '...B.LLG.', '....B....', '..RR.RR..', '.RWRRRRA.', '.RRRRRAA.', '.RRRRAAA.', '..RA.AA..'],
  Pear: ['....BGG..', '....BLG..', '...YLG...', '...LLG...', '..YWLLG..', '.YWLLLLG.', '.YLLLLGG.', '..LLLGG..'],
  Carrot: ['.....L.L.', '....GLLG.', '....OOGLG', '...WYOO..', '..WYOOO..', '..OOOD...', '.YOOD....', '.OD......', 'D........'],
  book: ['.RRR.RRR.', 'RWWWRWWWR', 'RWWWSWWWR', 'RBBBSBBBR', 'RWWWSWWWR', 'RBWWSBBWR', 'RWWWSWWWR', 'ABBBABBBA', '....A....'],
};

export function icon(key) {
  const el = node('span', 'va-icon');
  el.innerHTML = svg(sprite(art[key], palette));
  return el;
}
