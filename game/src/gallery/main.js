// Icon gallery (dev page): /pages/gallery.html. HUD icons and every item's inventory icon at 4x on a neutral checkerboard.
// Query: ?scale=4 &bg=checker|dark|light &only=icons,items
import { SECTIONS } from './sections.js';
import { el } from './ui.js';

const q = new URLSearchParams(location.search);
const state = {
  scale: Number(q.get('scale')) || 4,
  bg: ['checker', 'dark', 'light'].includes(q.get('bg')) ? q.get('bg') : 'checker',
  only: q.get('only') ? q.get('only').split(',') : null,
};

const root = document.getElementById('root'), bar = document.getElementById('bar');

function render() {
  root.className = state.bg;
  root.replaceChildren();
  const t0 = performance.now();
  for (const [id, fn] of SECTIONS) {
    if (state.only && !state.only.includes(id)) continue;
    try { root.append(fn(state)); } catch (e) { root.append(el('section', { id }, el('h2', {}, id), el('div', { class: 'err' }, String(e?.stack || e)))); }
  }
  document.title = 'Ranked game · icon gallery (' + Math.round(performance.now() - t0) + ' ms)';
  document.body.dataset.ready = '1';
}

function controls() {
  const btn = (label, on, set) => el('button', { 'aria-pressed': String(on), onclick: () => { set(); controls(); render(); } }, label);
  bar.replaceChildren(
    el('b', {}, 'Icon gallery'),
    el('nav', {}, ...SECTIONS.map(([id]) => el('a', { href: '#' + id }, id))),
    el('div', { class: 'ctl' }, el('span', {}, 'scale'), ...[2, 3, 4, 6].map((s) => btn(s + 'x', state.scale === s, () => { state.scale = s; }))),
    el('div', { class: 'ctl' }, el('span', {}, 'backdrop'), ...['checker', 'dark', 'light'].map((b) => btn(b, state.bg === b, () => { state.bg = b; }))),
  );
}

controls();
render();
