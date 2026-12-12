// OWNER: game-tools. The HUD's button icons, hand-drawn pixel sprites baked once (pure: no DOM), same style as ./index.js:
// a 1-px ink outline, light from the top-left. `uiIcon(name)` is the <svg> markup for a button (crisp at any whole-number
// scale; the box that holds it sets the size), `UI_ICONS[name]()` the baked sprite.
//
//   work       clipboard with ticks   the player's work: weeks, claims, ships, exclusions (the in-game tools)
//   home       a house                a player's home
//   visit      an open door + arrow   someone else's home
//   dress      a tunic                the wardrobe (dress up / gear)
//   back       a left arrow           back to the stage
//   guestbook  an open book           the home's guestbook
//   edit       a mallet               edit the home
//   rules      a closed tome with an i  the rule book (the info button on the top bar, the ? in the panels)
//   chevronL / chevronR               previous / next week
//   refresh    a circular arrow       fetch the week again (WORK tab)
import { K, strBake, svg } from '../../pixel/engine.js';

// Rows hold the fill only; the outline is added around them, so a sprite is two pixels wider and taller than its rows.
export function sprite(rows, pal) {
  const f = strBake(rows, pal), w = f.w + 2, h = f.h + 2, col = new Array(w * h).fill(null);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) col[(y + 1) * w + x + 1] = f.col[y * f.w + x];
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && col[y * w + x];
  const ink = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!col[y * w + x] && (solid(x, y - 1) || solid(x - 1, y) || solid(x + 1, y) || solid(x, y + 1))) ink.push(y * w + x);
  for (const i of ink) col[i] = K;
  return { w, h, col };
}

const settings = () => sprite([
  '....HH....',
  '.HH.HH.HH.',
  '.HMMMMMMH.',
  '..MH..HM..',
  'HHM....MHH',
  'MMS....SMM',
  '..SM..MS..',
  '.MSSSSSSM.',
  '.MM.SS.MM.',
  '....SS....',
], { H: '#f1f6ff', M: '#a7bbd3', S: '#657a9b' });

const work = () => sprite([
  '...mMMMm...',
  '.BBBMMMBBB.',
  '.BPPPPPPPB.',
  '.BPgPnnnPB.',
  '.BPPPPPPPB.',
  '.BPgPnnnPB.',
  '.BPPPPPPPB.',
  '.BPgPnnPPB.',
  '.BPPPPPPPb.',
  '.bBBBBBBBb.',
], { B: '#c58a4c', b: '#85552a', P: '#f8eed6', M: '#d6dbe6', m: '#8793aa', g: '#3aa862', n: '#7a6a56' });

const home = () => sprite([
  '.....r.....',
  '....rRr..cc',
  '...rRRRr.cc',
  '..rRRRRRr.c',
  '.rRRRRRRRr.',
  'rrrrrrrrrrr',
  '.WWWWWWWWD.',
  '.WsssWWbbD.',
  '.WsssWWbbD.',
  '.WWWWWWbyD.',
  '.WWWWWWbbD.',
  '.DDDDDDDDD.',
], { r: '#a8321e', R: '#e8643a', c: '#b8542c', W: '#f6e8cc', D: '#c9b38a', s: '#7ac4f0', b: '#8a5530', y: '#ffd34d' });

const visit = () => sprite([
  '.......DDDDDD',
  '.......DbbbbD',
  '.......DbbbbD',
  '....g..DbbbbD',
  '....gg.DbbbyD',
  'ggggggg.bbbbD',
  '....gg.DbbbbD',
  '....g..DbbbbD',
  '.......DbbbbD',
  '.......DDDDDD',
], { D: '#c9b38a', b: '#8a5530', y: '#ffd34d', g: '#5ee08a' });

const dress = () => sprite([
  '..SSS..SSS..',
  '.SSSSccSSSS.',
  'SSSSSSSSSSSS',
  'SSSSSSSSSSSS',
  'ssSSSSSSSSss',
  '..SSSSSSSSd.',
  '..SSSSSSSSd.',
  '..SSSBBSSSd.',
  '..SSSSSSSSd.',
  '..dddddddd..',
], { S: '#6fb3ff', s: '#4a86d0', d: '#3a64b0', c: '#dff0ff', B: '#ffd34d' });

const back = () => sprite([
  '....a.....',
  '...aa.....',
  '..aaa.....',
  '.aaaaaaaaa',
  'aaaaaaaaad',
  '.aaaaaaadd',
  '..aadd....',
  '...ad.....',
  '....d.....',
], { a: '#ffe08a', d: '#d89a2a' });

const guestbook = () => sprite([
  'pPPPPPmPPPPPp',
  'PPnnnPmPnnnPP',
  'PPPPPPmPPPPPP',
  'PPnnnPmPnnnPP',
  'PPPPPPmPPPPPP',
  'PPnnPPmPnnPPP',
  'PPPPPPmPPPPPP',
  'CCCCCCCCCCCCC',
], { P: '#f8eed6', p: '#d8c9a4', m: '#b09c74', n: '#7a6a56', C: '#4a58d0' });

const edit = () => sprite([
  'LLLLLLLm',
  'LMMMMMMm',
  'LMMMMMMm',
  'mmmmmmmm',
  '..bbd...',
  '..bbd...',
  '..bbd...',
  '..bbd...',
  '..bbd...',
  '..bbd...',
], { L: '#e6ebf5', M: '#aab4c8', m: '#6f7b94', b: '#c58a4c', d: '#85552a' });

const chevronL = () => sprite(['...a', '..aa', '.aaa', 'aaaa', '.aaa', '..aa', '...a'], { a: '#ffe08a' });
const chevronR = () => sprite(['a...', 'aa..', 'aaa.', 'aaaa', 'aaa.', 'aa..', 'a...'], { a: '#ffe08a' });

// A closed tome: blue leather, a gold "i" on the cover, cream page edges at the foot, a darker spine on the left.
const rules = () => sprite([
  'bbBBBBBBBl',
  'bbBBBByyBl',
  'bbBBBBBBBl',
  'bbBByyyyBl',
  'bbBBBByyBl',
  'bbBBBByyBl',
  'bbBByyyyBl',
  'bbBBBBBBBl',
  'bbPPPPPPPl',
  'bbpppppppl',
], { B: '#5a6ae0', b: '#33409e', l: '#27327c', y: '#ffd34d', P: '#f8eed6', p: '#d8c9a4' });

// A circular arrow (clockwise, the head at the top right): fetch again.
const refresh = () => sprite([
  '...aaaaaaaa',
  '..a....aaa.',
  '.a......a..',
  '.a.........',
  '.a.......a.',
  '.a.......a.',
  '..a.....a..',
  '...aaaaa...',
], { a: '#ffe08a' });

export const UI_ICONS = { work, refresh, home, visit, dress, back, guestbook, edit, rules, settings, chevronL, chevronR };

const cache = new Map();
// The icon as markup for a button: a box of whole sprite pixels (`--u` CSS px each, set on the button; 2px by default),
// holding the crisp <svg>. Baked once per name.
export function uiIcon(name, cls = '') {
  const key = `${name}|${cls}`;
  if (!cache.has(key)) {
    const bake = UI_ICONS[name];
    if (!bake) throw new Error(`No such UI icon: ${name}`);
    const b = bake();
    cache.set(key, `<span class="ui-ic ${cls}" style="width:calc(var(--u,2px) * ${b.w});height:calc(var(--u,2px) * ${b.h})">${svg(b)}</span>`);
  }
  return cache.get(key);
}
