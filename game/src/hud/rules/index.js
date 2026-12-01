// The rule book: a magic tome that opens over the dimmed stage. The text is the server's (GET api/rules, see source.js) when it has
// one, else the bundled default rules.md (markdown.js renders it, art.js draws its pictures).
//
//   openRules({ chapter })   open the book (at a chapter id: start, points, lp, ranks, raids, loot, seasons, home, auto); open already: turn to it
//   closeRules()             close it
//   rulesOpen()              true while it is open (the tools panel's own Esc handler checks the body's .rb-on class)
//
// Pages: each chapter is laid out in CSS columns one page wide and one page tall, and a page is a window onto one column, so any
// amount of text flows into as many pages as it needs, nothing scrolls, and a resize just lays it out again. A spread is two pages;
// a chapter always starts on a left page. Turning a page flips a leaf over the book (reduced motion: instant). Keys: left / right (or
// PageUp / PageDown) turn, Home / End, 1..9 chapters, Esc closes. Every key is kept from the game underneath while the book is open.
import './rules.css';
import source from './rules.md?raw';
import { rulesSource } from './source.js';
import { parseBook, renderChapter, esc } from './markdown.js';
import { directive } from './art.js';
import { textures, pageLook } from './paper.js';
import { EMBLEMS, FALLBACK_EMBLEM, CHROME, svgUrl, planTail } from './emblems.js';
import { svg } from '../../pixel/engine.js';
import { uiIcon } from '../../assets/icons/ui.js';

let BOOK = parseBook(source);
export let CHAPTERS = BOOK.chapters.map(({ id, title, tab }) => ({ id, title, tab }));
// The server's book replaces the bundled one once, before the first opening (a book that does not parse keeps the default).
let loaded = null;
export function loadRules({ fetchFn } = {}) {
  return (loaded ??= rulesSource({ fallback: source, fetchFn }).then((text) => {
    if (text === source) return;
    try {
      const book = parseBook(text);
      if (!book.chapters.length) return;
      BOOK = book;
      CHAPTERS = book.chapters.map(({ id, title, tab }) => ({ id, title, tab }));
      htmlCache.clear();
    } catch { /* keep the default book */ }
  }));
}
// The textures and the small ornaments the CSS paints with, as custom properties on the book's root (built on the first opening).
let skin = null;
const bookSkin = () => skin ?? (skin = Object.entries({
  fibre: textures().fibre, mottle: textures().mottle, ring: textures().ring, blot: textures().blot, edge: textures().edge, leather: textures().leather,
  corner: svgUrl(CHROME.corner()), buckle: svgUrl(CHROME.buckle()), fleuron: svgUrl(CHROME.fleuron()), diamond: svgUrl(CHROME.diamond()), flourish: svgUrl(CHROME.flourish()),
}).map(([k, v]) => `--tx-${k}:${v}`).join(';'));
// Motes of light drifting round the book: where each is, how big, how long it takes and when it starts (fixed, so the book looks the same every time).
const MOTES = Array.from({ length: 22 }, (_, i) => {
  const r = (n) => { const x = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
  const side = i % 4, along = r(1) * 100, out = 1 + r(2) * 15;
  const [x, y] = side === 0 ? [-out, along] : side === 1 ? [100 + out, along] : side === 2 ? [along, -out * 1.4] : [along, 100 + out * 1.4];
  return `<i style="--x:${x.toFixed(1)}%;--y:${y.toFixed(1)}%;--s:${1 + Math.floor(r(3) * 3)};--d:${(5 + r(4) * 6).toFixed(1)}s;--dl:-${(r(5) * 10).toFixed(1)}s;--o:${(0.55 + r(6) * 0.4).toFixed(2)}"></i>`;
}).join('');
const TAB_COLORS = ['#b8421f', '#2f7bd0', '#3a9a52', '#8a4ac8', '#c8901a', '#1f9a9a', '#c04070', '#6f8a2a', '#5f6a8a'];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const htmlCache = new Map();
const chapterHtml = (i) => {
  if (!htmlCache.has(i)) htmlCache.set(i, renderChapter(BOOK.chapters[i], { directive, kicker: i === 0 ? 'The rule book' : `Chapter ${i}` }));
  return htmlCache.get(i);
};

let root = null, opener = null, st = null, resizeTimer = 0;

export const rulesOpen = () => Boolean(root);

let opening = false;
export function openRules({ chapter } = {}) {
  if (root) { if (chapter) goChapter(chapter); return; }
  if (opening) return;
  opening = true;
  loadRules().finally(() => { opening = false; if (!root) openBook({ chapter }); });
}

function openBook({ chapter } = {}) {
  opener = document.activeElement;
  root = document.createElement('div');
  root.className = 'rb';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'The rule book');
  root.tabIndex = -1;
  root.style.cssText = bookSkin();
  root.innerHTML = `<div class="rb-dim" data-close></div>
    <div class="rb-book">
      <div class="rb-aura" aria-hidden="true"></div>
      <div class="rb-motes" aria-hidden="true">${MOTES}</div>
      <div class="rb-cover" aria-hidden="true"><i class="rb-hinge t"></i><i class="rb-hinge b"></i><i class="rb-clasp"></i></div>
      <div class="rb-block" aria-hidden="true"></div>
      <div class="rb-spread">
        <div class="rb-slot rb-l" data-slot="l"></div><div class="rb-slot rb-r" data-slot="r"></div>
        <div class="rb-leaf" hidden><div class="rb-face rb-front"></div><div class="rb-face rb-back"></div><i class="rb-shade"></i></div>
        <div class="rb-slot rb-m" aria-hidden="true"><div class="rb-view"><div class="rb-flow"></div></div></div>
      </div>
      <i class="rb-corner tl" aria-hidden="true"></i><i class="rb-corner tr" aria-hidden="true"></i><i class="rb-corner bl" aria-hidden="true"></i><i class="rb-corner br" aria-hidden="true"></i>
      <nav class="rb-tabs" aria-label="Chapters">${CHAPTERS.map((c, i) => `<button type="button" class="rb-tab" data-ch="${i}" style="--tc:${TAB_COLORS[i % TAB_COLORS.length]}" title="${esc(c.title)}"><i class="rb-rib"><b>${i + 1}</b><span>${esc(c.tab.toUpperCase())}</span></i></button>`).join('')}</nav>
      <button type="button" class="rb-x" data-close aria-label="Close the rule book" title="Close (Esc)">X</button>
      <button type="button" class="rb-arrow rb-prev" data-turn="-1" aria-label="Previous page" title="Previous page (Left)">${uiIcon('chevronL')}</button>
      <button type="button" class="rb-arrow rb-next" data-turn="1" aria-label="Next page" title="Next page (Right)">${uiIcon('chevronR')}</button>
      <p class="rb-live" aria-live="polite"></p>
    </div>`;
  document.body.append(root);
  document.body.classList.add('rb-on');
  root.addEventListener('click', onClick);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);
  st = { spreads: [], cur: 0, busy: false, want: null, w: 0, h: 0, gap: 0, fs: 16, bottoms: [] };
  layout(startChapter(chapter));
  root.focus({ preventScroll: true });
  document.fonts?.ready.then(() => { if (root && !st.busy) layout(); });
}

export function closeRules() {
  if (!root) return;
  clearTimeout(resizeTimer);
  window.removeEventListener('keydown', onKey, true);
  window.removeEventListener('resize', onResize);
  root.remove(); root = null; st = null;
  document.body.classList.remove('rb-on');
  if (opener?.isConnected) opener.focus?.({ preventScroll: true });
  opener = null;
}

// ---- layout: measure every chapter, build the list of spreads ----
const startChapter = (id) => Math.max(0, CHAPTERS.findIndex((c) => c.id === id));
const chapterOfSpread = (i) => st.spreads[i]?.c ?? 0;

function layout(chapterIndex) {
  const keep = chapterIndex === undefined ? st.spreads[st.cur] : null;
  const m = root.querySelector('.rb-m .rb-view'), flow = m.firstElementChild;
  st.w = Math.floor(m.clientWidth); st.h = Math.floor(m.clientHeight);
  st.gap = Math.max(24, Math.round(st.w * 0.08));
  flow.style.cssText = `--pw:${st.w}px;--ph:${st.h}px;--gap:${st.gap}px`;
  st.spreads = [];
  st.pages = [];
  st.bottoms = [];
  st.fs = parseFloat(getComputedStyle(flow).fontSize) || 16;
  CHAPTERS.forEach((_, c) => {
    flow.innerHTML = chapterHtml(c);
    const n = Math.max(1, Math.round((flow.scrollWidth + st.gap) / (st.w + st.gap)));
    st.pages[c] = n;
    st.bottoms[c] = contentBottoms(flow, n);
    for (let p = 0; p < n; p += 2) st.spreads.push({ c, p });
  });
  flow.innerHTML = '';
  let at = 0;
  if (chapterIndex !== undefined) at = st.spreads.findIndex((s) => s.c === chapterIndex);
  else if (keep) at = Math.max(0, st.spreads.findIndex((s) => s.c === keep.c && s.p <= keep.p + 1 && keep.p <= s.p + 1));
  show(Math.max(0, at));
}

// Where the text of each page of the chapter in `flow` ends (px from the top of the page's view), so the empty rest can be dressed.
function contentBottoms(flow, n) {
  // the book may be mid-way through its opening animation (a scale), so the rects are divided by the scale they are drawn at
  const stride = st.w + st.gap, base = flow.getBoundingClientRect(), k = base.height / flow.offsetHeight || 1, bottoms = new Array(n).fill(0);
  for (const el of flow.children) {
    for (const r of el.getClientRects()) {
      if (!r.height) continue;
      const col = Math.min(n - 1, Math.max(0, Math.floor((r.left - base.left + r.width / 2) / k / stride)));
      bottoms[col] = Math.max(bottoms[col], (r.bottom - base.top) / k);
    }
  }
  return bottoms;
}

function onResize() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (root && !st.busy) layout(); }, 120);
}

// ---- pages ----
const emblem = (c) => EMBLEMS[CHAPTERS[c].id] ?? EMBLEMS[FALLBACK_EMBLEM];
const plateHtml = (c, u, full) => {
  const e = emblem(c), b = e.bake();
  return `<figure class="rb-plate${full ? ' full' : ''}"><span class="rb-sp" style="--w:${b.w};--h:${b.h};--u:${u}px">${svg(b)}</span><figcaption>${esc(e.caption)}</figcaption></figure>`;
};

// What fills the empty rest of a page: on the end of a chapter, its emblem in a plate; on any page with room, a small tailpiece.
// A blank page (a chapter of an odd number of pages) is one whole plate.
function tailHtml(c, p) {
  const fs = st.fs, b = emblem(c).bake();
  if (p >= st.pages[c]) {
    const u = Math.max(3, Math.min(7, Math.floor((st.h - 8 * fs) / b.h), Math.floor((st.w - 5 * fs) / b.w)));
    return `<div class="rb-tail" style="top:0;height:100%">${plateHtml(c, u, true)}</div>`;
  }
  const free = st.h - st.bottoms[c][p], top = st.bottoms[c][p];
  const plan = planTail({ free, fs, h: b.h, plate: p === st.pages[c] - 1 && p % 2 === 1 });
  if (plan.kind === 'plate') return `<div class="rb-tail" style="top:${Math.round(top + fs * 0.4)}px;height:${Math.round(free - fs * 0.4)}px">${plateHtml(c, plan.u, false)}</div>`;
  if (plan.kind === 'flourish') return `<div class="rb-tail" style="top:${Math.round(top + Math.max(fs * 0.9, Math.min((free - fs * 2) / 2, fs * 1.8)))}px;height:${Math.round(fs * 2)}px"><i class="rb-tailpiece"></i></div>`;
  return '';
}

function pageEl(c, p, number) {
  const el = document.createElement('div');
  el.className = 'rb-page ' + (number % 2 ? 'rb-verso' : 'rb-recto');
  const look = pageLook(number);
  el.style.cssText = `--fx:${look.fx}px;--fy:${look.fy}px;--mx:${look.mx}px;--my:${look.my}px;--sx:${look.sx}%;--sy:${look.sy}%;--stain:${look.stain ? `var(--tx-${look.stain})` : 'linear-gradient(transparent,transparent)'}`;
  if (p >= st.pages[c]) {
    el.classList.add('rb-blank');
    el.innerHTML = `<div class="rb-view">${tailHtml(c, p)}</div><span class="rb-num">${number}</span>`;
    return el;
  }
  el.innerHTML = `<div class="rb-view"><div class="rb-flow" style="--pw:${st.w}px;--ph:${st.h}px;--gap:${st.gap}px;transform:translateX(${-p * (st.w + st.gap)}px)">${chapterHtml(c)}</div>${tailHtml(c, p)}</div><span class="rb-num">${number}</span>`;
  return el;
}
const pagesOf = (i) => { const s = st.spreads[i]; return [pageEl(s.c, s.p, 2 * i + 1), pageEl(s.c, s.p + 1, 2 * i + 2)]; };

function paint(i, sides = 'lr') {
  const [l, r] = pagesOf(i);
  if (sides.includes('l')) root.querySelector('.rb-l').replaceChildren(l);
  if (sides.includes('r')) root.querySelector('.rb-r').replaceChildren(r);
}

function chrome() {
  const c = chapterOfSpread(st.cur);
  root.querySelectorAll('.rb-tab').forEach((t) => { const on = +t.dataset.ch === c; t.classList.toggle('on', on); if (on) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current'); });
  root.querySelector('.rb-prev').disabled = st.cur === 0;
  root.querySelector('.rb-next').disabled = st.cur === st.spreads.length - 1;
  root.querySelector('.rb-live').textContent = `${CHAPTERS[c].title}, pages ${2 * st.cur + 1} and ${2 * st.cur + 2}`;
}

function show(i) {
  st.cur = Math.max(0, Math.min(st.spreads.length - 1, i));
  paint(st.cur);
  chrome();
}

function turnTo(target) {
  target = Math.max(0, Math.min(st.spreads.length - 1, target));
  if (st.busy) { st.want = target; return; }
  if (target === st.cur) return;
  if (reduced()) { show(target); return; }
  const forward = target > st.cur, leaf = root.querySelector('.rb-leaf');
  const from = root.querySelector(forward ? '.rb-r' : '.rb-l');
  const onto = root.querySelector(forward ? '.rb-l' : '.rb-r');
  const [newL, newR] = pagesOf(target);
  const landing = forward ? newL : newR;
  st.busy = true;
  // forward: the new right page waits under the leaf, the leaf carries the old right page over and lands as the new left page;
  // backward: the mirror image
  leaf.className = `rb-leaf ${forward ? 'fwd' : 'back'}`;
  leaf.querySelector('.rb-front').replaceChildren(from.firstElementChild);
  leaf.querySelector('.rb-back').replaceChildren(landing);
  from.replaceChildren(forward ? newR : newL);
  leaf.hidden = false;
  void leaf.offsetWidth;
  leaf.classList.add('go');
  st.cur = target;
  chrome();
  const done = () => {
    if (!leaf.isConnected) return; // closed (and possibly reopened) during the turn
    onto.replaceChildren(landing); // keep the exact face the reader just saw land
    leaf.querySelector('.rb-front').replaceChildren();
    leaf.hidden = true; leaf.className = 'rb-leaf';
    st.busy = false;
    const want = st.want; st.want = null;
    if (want !== null && want !== st.cur) turnTo(want);
  };
  const flip = leaf.getAnimations()[0];
  if (flip) flip.finished.then(done, done); // cancellation (e.g. motion preference change) also lands cleanly
  else done();
}

function goChapter(id) {
  const c = typeof id === 'number' ? id : startChapter(id);
  const at = st.spreads.findIndex((s) => s.c === c);
  if (at >= 0) turnTo(at);
}

// ---- input ----
function onClick(e) {
  const t = e.target.closest?.('[data-close],[data-turn],[data-ch],[data-go]');
  if (!t) return;
  if ('close' in t.dataset) closeRules();
  else if (t.dataset.turn) turnTo((st.want ?? st.cur) + +t.dataset.turn);
  else if (t.dataset.ch) goChapter(+t.dataset.ch);
  else if (t.dataset.go) { e.preventDefault(); goChapter(t.dataset.go); }
}

function onKey(e) {
  if (!root || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  if (k === 'Tab') {
    const items = [...root.querySelectorAll('button:not(:disabled)')];
    const first = items[0], last = items.at(-1);
    if (!root.contains(document.activeElement) || document.activeElement === root) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    e.stopImmediatePropagation();
    return;
  }
  e.stopImmediatePropagation();
  if (k === 'Escape') { e.preventDefault(); closeRules(); return; }
  const at = st.want ?? st.cur;
  if (k === 'ArrowRight' || k === 'PageDown') { e.preventDefault(); turnTo(at + 1); }
  else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); turnTo(at - 1); }
  else if (k === 'Home') { e.preventDefault(); turnTo(0); }
  else if (k === 'End') { e.preventDefault(); turnTo(st.spreads.length - 1); }
  else if (/^[1-9]$/.test(k) && +k <= CHAPTERS.length) { e.preventDefault(); goChapter(+k - 1); }
  else if (k === 'Enter' || k === ' ') { /* a focused button still activates: leave the default alone */ }
  else if (k.startsWith('Arrow')) e.preventDefault();
}
// the home's WASD keys are released while the book is open: let the game see the release
