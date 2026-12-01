// ?check=1: a layout report for scripts/check.sh, written as JSON into document.title.
//   ok = the page does not scroll, no label and value of a stats list collide, nothing spills out of the viewport, panels do not overlap, no box clips its
//        content (mark deliberate overhangs with data-overhang), no JS errors, both chart kinds drawn, a WebGL
//        canvas exists, and no HUD panel covers what the stage is about: every player's feet and head, every plinth's numeral
//        (the place 1/2/3 carved on its front) and the boss's head and feet (scene.anchor) are on screen and outside every panel,
//        no name tag hides under a panel, no tag covers another tag, a head or a numeral (a hero's own tag may sit over its own feet:
//        it stands on the plinth's front edge), and the plinth numerals and the boss stay clear of each other's tags.
//        A second pass opens a player panel and the boss panel and checks the same (for the opened target only).
// ?check=1&tools=cleo,ben,ada (no fixture: the dev server must reach the Ranked app, see scripts/check.sh) checks the tools
//   panel instead: it opens the DAILY LP (weeks), MATCH HISTORY (history) and WORK tabs of each listed player (hash routes), and in WORK an earlier week
//   and a picked repo, and fails on page scroll, an element spilling out of the panel, horizontal overflow in a table, list
//   or table cell, a control cut by an ancestor that clips, a one-line label broken over two, body text too small to read, an API error and JS errors.
//   The panel is a fixed frame: its box, header, tab bar and body may not move or resize between tabs, players and
//   loading states, and a tab's columns keep their widths from one player to the next.
//   Each view is measured only when its tab has loaded and its layout has held still for several frames.
//   It measures only when ready: every web font loaded and the layout, anchors and tags unchanged for several rendered
//   frames (see "readiness" below); a page that never gets there fails with notReady instead of measuring too early.
import { $, $$, wait } from './dom.js';

const name = (el) => {
  const own = typeof el.className === 'string' && el.className ? el.className.split(' ').filter((c) => c !== 'box')[0] || 'box' : el.tagName.toLowerCase();
  return el.dataset?.id ? `${own}[${el.dataset.id}]` : own;
};

// Anchors of the stage that must stay visible, as { name, x, y }. only = { kind, id } limits it to one target (a selection).
function stagePoints(only = null) {
  const { scene, s } = window.__ranked, pts = [];
  const add = (name, t) => { const a = scene?.anchor?.(t); pts.push({ name, ...(a ?? { x: NaN, y: NaN }) }); };
  for (const p of s.ordered) {
    if (only && !(only.kind === 'player' && only.id === p.id)) continue;
    add(p.id + '.feet', { kind: 'player', id: p.id, part: 'feet' }); add(p.id + '.head', { kind: 'player', id: p.id, part: 'head' });
    if (!only) { add(p.id + '.plinth', { kind: 'plinth', id: p.id }); add(p.id + '.plinth-base', { kind: 'plinth', id: p.id, part: 'base' }); }
  }
  if (s.boss && (!only || only.kind === 'boss')) { const id = s.boss.boss.id; add('boss.head', { kind: 'boss', id, part: 'head' }); add('boss.feet', { kind: 'boss', id, part: 'feet' }); }
  return pts;
}

function layout(only = null) {
  const hud = $('.hud');
  const vw = innerWidth, vh = innerHeight;
  const pageScrolls = document.documentElement.scrollHeight > vh + 1 || document.documentElement.scrollWidth > vw + 1 || document.body.scrollHeight > vh + 1;
  const spill = [], clipped = [], cut = [], overlap = [];
  const clipAncestor = (el) => { for (let a = el.parentElement; a && a !== hud; a = a.parentElement) { const c = getComputedStyle(a); if (/hidden|clip/.test(c.overflowX + c.overflowY)) return a; } return null; };
  for (const el of hud.querySelectorAll('*')) {
    if (el.closest('[data-overhang]') || el.closest('.scroll') || el.closest('svg') || el.closest('[hidden]')) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width && r.height && (r.bottom > vh + 1 || r.right > vw + 1 || r.top < -1 || r.left < -1)) spill.push(name(el));
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const anc = hasText && r.width && clipAncestor(el);
    if (anc && cs.textOverflow !== 'ellipsis') { const ar = anc.getBoundingClientRect(); if (r.left < ar.left - 1 || r.right > ar.right + 1 || r.top < ar.top - 1 || r.bottom > ar.bottom + 1) cut.push(`${name(el)}<${name(anc)}`); }
    const clips = (o) => o === 'hidden' || o === 'clip';
    if (!el.clientHeight && !el.clientWidth) continue;
    if (clips(cs.overflowY) && el.scrollHeight > el.clientHeight + 2) clipped.push(`${name(el)}:y`);
    if (clips(cs.overflowX) && cs.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 2) clipped.push(`${name(el)}:x`);
  }
  // labels and values of a stats list (dl) never share space: two of them on one line must not collide
  const collide = [];
  for (const dl of $$('.hud dl')) {
    if (dl.closest('[hidden]') || !dl.getClientRects().length) continue;
    const cells = [...dl.querySelectorAll('dt, dd')].filter((x) => x.getClientRects().length).map((x) => [x, x.getBoundingClientRect()]);
    for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) {
      const [a, ar] = cells[i], [b, br] = cells[j];
      if (ar.left < br.right - 1 && br.left < ar.right - 1 && ar.top < br.bottom - 1 && br.top < ar.bottom - 1) collide.push(`${a.textContent.trim().slice(0, 12)}&${b.textContent.trim().slice(0, 12)}`);
    }
    if (dl.scrollWidth > dl.clientWidth + 1) collide.push('dl:' + name(dl) + ':x');
  }
  // panels: no two of them may overlap (the middle of the stage stays free)
  const boxes = $$('.hud .box', document).filter((b) => b.getClientRects().length && !b.closest('[hidden]') && !b.parentElement.closest('.box'));
  const rects = boxes.map((b) => [name(b), b.getBoundingClientRect()]);
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const [an, a] = rects[i], [bn, b] = rects[j];
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap.push(`${an}&${bn}`);
  }
  // the stage: the middle band of the viewport must be free of panels
  const stage = { left: vw * 0.36, right: vw * 0.62, top: vh * 0.3, bottom: vh * 0.6 };
  const blocks = rects.filter(([, r]) => r.left < stage.right && r.right > stage.left && r.top < stage.bottom && r.bottom > stage.top).map(([n]) => n);
  // the stage: feet, heads, plaques and the boss must be on screen and not under a panel; name tags must not hide under one
  const covered = [], pad = 2;
  for (const pt of stagePoints(only)) {
    if (!(pt.x >= 0 && pt.x <= vw && pt.y >= 0 && pt.y <= vh)) { covered.push(pt.name + ':off'); continue; }
    const hit = rects.find(([, r]) => pt.x > r.left - pad && pt.x < r.right + pad && pt.y > r.top - pad && pt.y < r.bottom + pad);
    if (hit) covered.push(pt.name + '<' + hit[0]);
  }
  const tags = $$('.h-tag').filter((tag) => !tag.hidden && tag.style.visibility !== 'hidden' && !(only && tag.dataset.id !== only.id));
  for (const tag of tags) {
    const t = tag.getBoundingClientRect();
    const hit = rects.find(([, r]) => t.left < r.right && r.left < t.right && t.top < r.bottom && r.top < t.bottom);
    if (hit) covered.push('tag[' + tag.dataset.id + ']<' + hit[0]);
  }
  // on the stage itself: a tag may not hide another figure's head or a numeral, nor sit on another tag
  const boxed = tags.map((tag) => [tag.dataset.id, tag.getBoundingClientRect()]);
  for (const pt of stagePoints(only)) {
    const own = pt.name.split('.')[0], feet = pt.name.endsWith('.feet');
    for (const [id, r] of boxed) {
      if (feet && id === own) continue;
      if (pt.x > r.left && pt.x < r.right && pt.y > r.top && pt.y < r.bottom) covered.push(pt.name + '<tag[' + id + ']');
    }
  }
  for (let i = 0; i < boxed.length; i++) for (let j = i + 1; j < boxed.length; j++) {
    const [an, a] = boxed[i], [bn, b] = boxed[j];
    if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) covered.push('tag[' + an + ']&tag[' + bn + ']');
  }
  return { pageScrolls, covered: covered.slice(0, 8), spill: [...new Set(spill)].slice(0, 8), clipped: [...new Set(clipped)].slice(0, 8), cut: [...new Set(cut)].slice(0, 8), overlap: overlap.slice(0, 6), collide: collide.slice(0, 4), stageBlocked: blocks.slice(0, 4) };
}

function webgl() {
  const c = $('#scene');
  if (!c) return false;
  try { const gl = c.getContext('webgl2') || c.getContext('webgl'); return Boolean(gl) && !gl.isContextLost(); } catch { return false; }
}

// ---- readiness: wait for signals, never for a fixed time ----
// The check used to sleep 1.8 s and measure. Under headless SwiftShader time is virtual, so a sleep says nothing about
// whether the web fonts arrived (a network fetch), the scene was framed (insets -> camera, on real frames) or the
// layout settled. Measured in the fallback font a layout differs from the real one, so a check that ran before the
// fonts came could pass or fail by chance. Now: every font family must be loaded (else the report says so), and the
// layout, the stage anchors and the name tags must be identical for several consecutive frames, with a frame rendered.
const FAMILIES = [['Press Start 2P', '16px'], ['VT323', '16px'], ['Pixelify Sans', '500 16px']];
const FONT_LIMIT = 15000, SETTLE_LIMIT = 8000, STABLE_FRAMES = 5;
const faceLoaded = (family) => [...document.fonts].some((f) => f.family.replaceAll('"', '') === family && f.status === 'loaded');

async function fontsReady() {
  const t0 = performance.now();
  // the stylesheet that declares the faces may still be in flight: nothing to load until it has arrived
  while (!FAMILIES.every(([f]) => [...document.fonts].some((x) => x.family.replaceAll('"', '') === f)) && performance.now() - t0 < FONT_LIMIT) await wait(50);
  try { await Promise.race([Promise.all(FAMILIES.map(([f, size]) => document.fonts.load(`${size} "${f}"`, 'Ag0'))), wait(Math.max(0, FONT_LIMIT - (performance.now() - t0)))]); } catch { /* reported below */ }
  const missing = FAMILIES.map(([f]) => f).filter((f) => !faceLoaded(f));
  return { missing, ms: Math.round(performance.now() - t0) };
}

const frame = () => new Promise((resolve) => { let done = false; const go = () => { if (!done) { done = true; resolve(); } }; requestAnimationFrame(go); setTimeout(go, 120); });

// What must stop moving before we measure: the panels' insets, every stage anchor, and every name tag.
function signature(only = null) {
  const { hud } = window.__ranked;
  const px = (n) => (Number.isFinite(n) ? Math.round(n) : n);
  return JSON.stringify([hud.insets(), stagePoints(only).map((p) => [p.name, px(p.x), px(p.y)]),
    $$('.h-tag').map((t) => { const r = t.getBoundingClientRect(); return [t.hidden, t.style.visibility, px(r.left), px(r.top)]; }), $$('.h-boss, .h-card, .c-moves li').length]);
}

// Redraw + re-place the tags every frame until the signature has been the same for STABLE_FRAMES frames in a row.
async function settled(only = null) {
  const { hud, labels, scene } = window.__ranked;
  const t0 = performance.now();
  let prev = '', same = 0, polls = 0;
  while (performance.now() - t0 < SETTLE_LIMIT) {
    await frame(); polls++; progress(`settling ${polls} frames`);
    scene?.settle?.(); // finish the focus glide: a slow renderer cannot wait for the frames it needs
    hud.redraw(); labels?.update();
    const sig = signature(only);
    same = sig === prev ? same + 1 : 0; prev = sig;
    const drew = !scene?.stats || scene.stats()?.calls > 0; // at least one real frame has been rendered
    if (same >= STABLE_FRAMES && drew) return { ok: true, polls, ms: Math.round(performance.now() - t0) };
  }
  return { ok: false, polls, ms: Math.round(performance.now() - t0) };
}

// While it runs the page title says where it is, so a run that never finishes (a starved machine) shows its last step
// in check.sh's output instead of a bare "no report".
const progress = (what) => { document.title = `check unfinished: ${what}`; };

export async function runCheck({ select }) {
  if (new URLSearchParams(location.search).get('check') === 'roster') {
    try { document.title = JSON.stringify(await runRosterCheck({ select })); }
    catch (e) { document.title = JSON.stringify({ ok:false, error:e.message, at:e.stack?.split('\n')[2] }); }
    return;
  }
  const tp = new URLSearchParams(location.search).get('tools');
  if (tp) return runToolsCheck(tp.split(',').filter(Boolean));
  const ready = {};
  progress('waiting for fonts'); const fonts = await fontsReady();
  ready.fonts = fonts.ms;
  const notReady = [];
  if (fonts.missing.length) notReady.push('fonts:' + fonts.missing.join(','));
  const first = await settled();
  ready.base = first.polls;
  if (!first.ok) notReady.push('layout-unsettled');
  const base = layout();
  const sparkCards = $$('.h-card').filter(c => c.getClientRects().length &&
    window.__ranked.s.players.find(p => p.id === c.dataset.id)?.spark.length >= 2);
  const charts = { season: $$('.pchart svg').length, sparks: $$('.pspark svg').length,
    missingSparks: sparkCards.filter(c => !c.querySelector('.pspark svg')).map(c => c.dataset.id) };
  const panels = {};
  for (const [label, target] of [['player', { kind: 'player', id: window.__ranked.s.ordered[1].id }], ['boss', window.__ranked.s.boss && { kind: 'boss', id: window.__ranked.s.boss.boss.id }]]) {
    if (!target) continue;
    select(target);
    const st = await settled(target);
    ready[label] = st.polls;
    if (!st.ok) notReady.push(label + '-unsettled');
    panels[label] = layout(target);
    if (!$('.h-sel .sel')) panels[label].spill.push('no-panel');
  }
  select(null);
  const errors = (window.__errors ?? []).slice(0, 4);
  const bad = (l) => l.pageScrolls || l.spill.length || l.clipped.length || l.cut.length || l.overlap.length || l.collide.length || l.stageBlocked.length || l.covered.length;
  const gl = webgl();
  const ok = !bad(base) && !Object.values(panels).some(bad) && !errors.length && charts.season >= 1 && !charts.missingSparks.length && gl && !notReady.length;
  document.title = JSON.stringify({ ok, art: document.documentElement.dataset.art, scheme: document.documentElement.dataset.theme, vw: innerWidth, vh: innerHeight, ...base, panels: Object.fromEntries(Object.entries(panels).filter(([, l]) => bad(l))), errors, charts, webgl: gl, notReady, ready });
}

// ---- the tools panel (?tools=cleo,ben,ada) ----
// A view is one (player, tab, state). The panel is opened by its hash route, like a player would link to it; a state is a
// click on the panel itself (an earlier week, a picked repo). The tools are read only, so the check only looks.
const TOOL_TABS = ['weeks', 'history', 'work'];
const FONT_MIN = { body: 15, head: 9 }; // px: Pixelify Sans is the reading font, Press Start 2P the caps headings
const scrolls = (cs) => /auto|scroll/.test(cs.overflowX + cs.overflowY);
const clips = (v) => v === 'hidden' || v === 'clip';

function toolsLayout() {
  const root = $('.tl-root'), panel = $('.tl');
  const vw = innerWidth, vh = innerHeight;
  const pageScrolls = document.documentElement.scrollHeight > vh + 1 || document.documentElement.scrollWidth > vw + 1 || document.body.scrollHeight > vh + 1;
  const out = { pageScrolls, spill: [], hscroll: [], clipped: [], small: [], wrapped: [] };
  if (!panel) return { ...out, spill: ['no-panel'] };
  const pr = panel.getBoundingClientRect();
  if (pr.left < -1 || pr.top < -1 || pr.right > vw + 1 || pr.bottom > vh + 1) out.spill.push('panel<window');
  const scroller = (el) => { for (let a = el.parentElement; a && a !== root; a = a.parentElement) if (scrolls(getComputedStyle(a))) return a; return null; };
  const inner = (a) => { const r = a.getBoundingClientRect(); return { left: r.left + a.clientLeft, right: r.left + a.clientLeft + a.clientWidth, top: r.top + a.clientTop, bottom: r.top + a.clientTop + a.clientHeight }; };
  for (const el of panel.querySelectorAll('*')) {
    if ((el.closest('svg') && el.tagName !== 'svg') || el.closest('[hidden]') || el.closest('.tl-scrim2')) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || !el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    // 1. out of the panel: sideways always; up and down only where nothing scrolls it into view
    const sc = scroller(el);
    if (r.left < pr.left - 1 || r.right > pr.right + 1 || (!sc && (r.top < pr.top - 1 || r.bottom > pr.bottom + 1))) out.spill.push(name(el));
    // 2. wider than the list or table that holds it
    if (sc) { const i = inner(sc); if (r.right > i.right + 1 || r.left < i.left - 1) out.hscroll.push(name(el) + '>' + name(sc)); }
    // (anything with its own text that is wider than its box counts too: visible overflow spills into the neighbour)
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const wide = (scrolls(cs) || clips(cs.overflowX) || el.matches('td,th') || ownText) && cs.textOverflow !== 'ellipsis' && el.clientWidth && el.scrollWidth > el.clientWidth + 1;
    if (wide) out.hscroll.push(name(el) + ':' + (el.scrollWidth - el.clientWidth));
    // 3. a control cut by an ancestor that clips (sideways by anything that clips or scrolls; up and down only by hidden)
    if (el.matches('button,a,input,select,textarea,[role=tab]')) {
      let scrolledUp = false; // once a list scrolls it, an outer box cutting it vertically is just the list's edge
      for (let a = el.parentElement; a && a !== root; a = a.parentElement) {
        const ac = getComputedStyle(a);
        if (ac.overflowX === 'visible' && ac.overflowY === 'visible') continue;
        const i = inner(a);
        if ((ac.overflowX !== 'visible' && (r.left < i.left - 1 || r.right > i.right + 1)) || (!scrolledUp && clips(ac.overflowY) && (r.top < i.top - 1 || r.bottom > i.bottom + 1))) { out.clipped.push(name(el) + '<' + name(a)); break; }
        if (/auto|scroll/.test(ac.overflowY)) scrolledUp = true;
      }
    }
    // 3b. a label that is meant to be one line (tab, button, chip, kind switch, week summary) broken over two
    if (el.matches('button:not(.tl-pick):not(.tl-stage):not(.tl-kind),[role=tab],.tl-chip,.tl-kind,.tl-sum,.tl-table.repos .tl-pick b,.tl-heat .hp')) {
      const tops = new Set(), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const mixed = el.matches('.tl-kind,.tl-sum');
      let top = -Infinity, bottom = Infinity;
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!n.textContent.trim() || n.parentElement.closest('svg')) continue;
        const range = document.createRange(); range.selectNodeContents(n);
        for (const q of range.getClientRects()) if (q.width > 1) {
          tops.add(Math.round(q.top / 4));
          top = Math.max(top, q.top); bottom = Math.min(bottom, q.bottom);
        }
      }
      // Mixed font sizes have different tops on the same line, but their text boxes still overlap vertically.
      if (mixed ? top >= bottom - 1 : tops.size > 1) out.wrapped.push(name(el));
    }
    // Heatmap LP values are whole numbers, never ellipsized (including the open week).
    if (el.matches('.tl-heat .hp') && el.textContent.trim() &&
        (!/^\d+$/.test(el.textContent.trim()) || el.scrollWidth > el.clientWidth + 1)) out.hscroll.push('heat-lp:' + el.textContent.trim());
    // 4. text too small to read
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) {
      const px = parseFloat(cs.fontSize), fam = cs.fontFamily;
      if ((/Pixelify/.test(fam) && px < FONT_MIN.body) || (/Press Start/.test(fam) && px < FONT_MIN.head)) out.small.push(name(el) + ':' + px.toFixed(1));
    }
  }
  for (const k of ['spill', 'hscroll', 'clipped', 'small', 'wrapped']) out[k] = [...new Set(out[k])].slice(0, 6);
  return out;
}

// The frame of the panel: what must never move or resize between tabs, players and loading states (fixed header, tab bar,
// body), and the widths of the body's columns, which must not change between players on the same tab.
const FRAME_PARTS = ['.tl', '.tl-head', '.tl-who', '.tl-switch', '.tl-x', '.tl-tabs', '.tl-pane'];
const boxOf = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; };
function frameBoxes() {
  const out = {};
  for (const sel of FRAME_PARTS) { const el = $(sel); out[sel] = el ? boxOf(el) : null; }
  $$('.tl-tabs [role=tab]').forEach((t, i) => { out['tab' + i] = boxOf(t); });
  $$('.tl-switch button').forEach((t, i) => { out['who' + i] = boxOf(t); });
  return out;
}
const columnsOf = () => {
  const row = $('.tl-pane .tl-grid, .tl-pane .tl-split');
  return row ? { key: row.className, cols: [...row.children].map((c) => { const b = boxOf(c); return [b[0], b[2]]; }) } : null;
};
const movedFrom = (base, now) => Object.keys(base).filter((k) => now[k] === undefined || JSON.stringify(base[k]) !== JSON.stringify(now[k])).map((k) => k + ':' + JSON.stringify(base[k]) + '>' + JSON.stringify(now[k]));

const rectsOf = () => JSON.stringify([...$('.tl-root').querySelectorAll('*')].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }));

// Ready = the wanted player and tab are shown, nothing is loading, there is no API error, and every box has held still for
// several rendered frames. An API error fails the view at once; it is not a reason to wait.
async function toolsSettled(want, isReady, seen = []) {
  const t0 = performance.now();
  let prev = '', same = 0, polls = 0;
  while (performance.now() - t0 < SETTLE_LIMIT * 2) {
    await frame(); polls++; progress(`${want.label}: settling ${polls}`);
    const root = $('.tl-root');
    if (!root) continue;
    const err = root.querySelector('.tl-state.err');
    if (err) return { ok: false, error: err.textContent.trim().slice(0, 80), polls };
    const shown = root.querySelector('.tl-switch [aria-pressed=true]')?.dataset.id === want.player && root.querySelector('[role=tab][aria-selected=true]')?.dataset.tab === want.tab;
    const loading = root.querySelector('.tl-state, .tl-spin');
    if (root.querySelector('.tl')) seen.push(frameBoxes());
    const sig = rectsOf();
    same = sig === prev && shown && !loading && $('.tl-pane')?.children.length && (!isReady || isReady()) ? same + 1 : 0; prev = sig;
    if (same >= STABLE_FRAMES) return { ok: true, polls };
  }
  return { ok: false, error: 'not ready', polls };
}

async function runToolsCheck(players) {
  const ready = {}, notReady = [], views = {}, columns = {};
  let baseline = null;
  progress('waiting for fonts'); const fonts = await fontsReady();
  if (fonts.missing.length) notReady.push('fonts:' + fonts.missing.join(','));
  const visit = async (player, tab, state, act, isReady) => {
    const label = [player, tab, state].filter(Boolean).join('/');
    if (act) act(); else location.hash = '#work/' + player + '/' + tab;
    const seen = [];
    const st = await toolsSettled({ player, tab, label }, isReady, seen);
    ready[label] = st.polls;
    const l = st.ok ? toolsLayout() : { spill: [], hscroll: [], clipped: [], small: [], wrapped: [], api: st.error };
    // fixed frame: every frame of every view (loading ones too) equals the first one; same tab, same columns
    l.shift = [];
    for (const boxes of seen) { baseline ??= boxes; l.shift.push(...movedFrom(baseline, boxes)); }
    const cols = st.ok ? columnsOf() : null;
    if (cols) { const key = tab + '|' + cols.key; columns[key] ??= cols.cols; if (JSON.stringify(columns[key]) !== JSON.stringify(cols.cols)) l.shift.push('columns ' + key + ':' + JSON.stringify(columns[key]) + '>' + JSON.stringify(cols.cols)); }
    l.shift = [...new Set(l.shift)].slice(0, 4);
    if (l.pageScrolls || l.spill.length || l.hscroll.length || l.clipped.length || l.wrapped.length || l.small.length || l.shift.length || l.api) views[label] = l;
    if (!st.ok) notReady.push(label);
  };
  for (const p of players) {
    for (const tab of TOOL_TABS) {
      await visit(p, tab);
      if (tab !== 'work') continue;
      const earlier = $('[data-act=step][data-dir="1"]:not(:disabled)');
      if (earlier) {
        const was = $('.tl-cur')?.textContent;
        await visit(p, tab, 'earlier week', () => earlier.click(), () => $('.tl-cur')?.textContent !== was);
      }
      const repo = $('[data-act=repo][data-repo]:not([data-repo=""])');
      if (repo) await visit(p, tab, 'one repo', () => repo.click(), () => $('.tl-main h4')?.textContent.includes(repo.dataset.repo.toUpperCase()));
    }
  }
  location.hash = '';
  const errors = (window.__errors ?? []).slice(0, 4);
  const ok = !Object.keys(views).length && !errors.length && !notReady.length;
  document.title = JSON.stringify({ ok, mode: 'tools', art: document.documentElement.dataset.art, scheme: document.documentElement.dataset.theme, vw: innerWidth, vh: innerHeight, views, errors, notReady, ready });
}

// The driver supplies an offline board through the normal board loader. Only the strip
// is under test for large teams: keep the three-hero stage checks in the base pass.
async function runRosterCheck({ select }) {
  const { hud, s } = window.__ranked;
  const board = s.ordered;
  const cards = () => $$('.h-card[data-id]').filter(visible);
  const ids = () => cards().map(c => c.dataset.id);
  const prev = () => $('[aria-label="Previous players"]');
  const next = () => $('[aria-label="Next players"]');
  const visible = el => Boolean(el?.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden';
  const assert = (ok, why) => { if (!ok) throw Error(why); };
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const strip = () => $('.h-players');
  const footprint = () => [strip(), $('.h-side'), $('#scene')].map(el => el.getBoundingClientRect().toJSON());
  const baseline = footprint();
  const render = players => hud.render({ ...s, players, ordered: players });
  const inside = (r, outer) => r.left >= outer.left-1 && r.right <= outer.right+1 && r.top >= outer.top-1 && r.bottom <= outer.bottom+1;

  function page(players, overflow) {
    const list = cards(), all = players.map(p => p.id), start = all.indexOf(list[0]?.dataset.id), end = start + list.length;
    assert(list.length && start >= 0 && same(ids(), all.slice(start,end)), 'unordered or missing cards: '+ids());
    assert(visible(prev()) === overflow && visible(next()) === overflow, 'unexpected paging controls');
    if (overflow) {
      assert(strip().innerText.includes(`Players ${start+1}–${end} of ${all.length}`), 'incorrect visible range: '+strip().innerText.slice(0,50));
      assert(prev().disabled === (start===0) && next().disabled === (end===all.length), 'incorrect end controls');
    }
    const rect = strip().getBoundingClientRect(), side = $('.h-side').getBoundingClientRect();
    assert(rect.right <= side.left+1 && rect.top >= innerHeight*.6 && inside(rect,{left:0,top:0,right:innerWidth,bottom:innerHeight}), 'roster outside reserved footprint');
    assert(document.documentElement.scrollWidth <= innerWidth+1 && document.documentElement.scrollHeight <= innerHeight+1, 'document scrolls');
    const row = list[0].getBoundingClientRect();
    for (const [i,c] of list.entries()) {
      const r = c.getBoundingClientRect();
      assert(inside(r,rect) && Math.abs(r.top-row.top)<1 && (!i || list[i-1].getBoundingClientRect().right <= r.left), 'partial or wrapped card '+c.dataset.id);
      for (const sel of ['.hud-top','.hud-top .lv','.count','.exp','.exp .to','.hud-stats span','.h-work']) {
        const els = [...c.querySelectorAll(sel)];
        assert(els.length, 'missing '+sel);
        for (const el of els) {
          const b = el.getBoundingClientRect();
          assert(visible(el) && b.width && b.height && inside(b,r), 'clipped '+sel+' '+c.dataset.id);
        }
      }
    }
    // Check actual text ink boxes against *all* clipping ancestors. The only
    // permitted truncation is the display name, available in the player panel.
    const walker = document.createTreeWalker(strip(),NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode, el = text.parentElement;
      if (!text.textContent.trim() || !visible(el) || el.closest('svg') ||
          (el.matches('.hud-top > span:first-child') && getComputedStyle(el).textOverflow==='ellipsis')) continue;
      const range = new Range(); range.selectNodeContents(text);
      for (const r of range.getClientRects()) {
        assert(inside(r,el.closest('.h-card')?.getBoundingClientRect() ?? rect), 'text outside card: '+text.textContent);
        for (let a=el; a && a!==strip(); a=a.parentElement) {
          if (/hidden|clip/.test(getComputedStyle(a).overflow) && !inside(r,a.getBoundingClientRect())) throw Error('clipped text: '+text.textContent);
        }
      }
    }
    for (const button of [prev(),next()].filter(visible)) assert(inside(button.getBoundingClientRect(),rect), 'partial pager');
    return { start,end };
  }

  function traverse(players, overflow) {
    // Bound every walk: a wrapping or stuck pager must fail, not hang CI.
    for (let n=0; overflow && !prev().disabled && n<players.length; n++) prev().click();
    let seen=[], pages=[];
    for (let n=0;n<players.length;n++) {
      page(players,overflow); seen.push(...ids()); pages.push(ids());
      assert(same(footprint(),baseline) && !visible($('.h-sel')) && !location.hash, 'paging changed stage, feed, or selection');
      if (!overflow || next().disabled) break;
      next().click();
    }
    assert(same(seen,players.map(p=>p.id)), 'incomplete standings walk');
    for (let i=pages.length-2;i>=0;i--) {
      prev().click(); page(players,true); assert(same(ids(),pages[i]),'backward page mismatch');
    }
    return pages;
  }

  const fonts = await fontsReady();
  assert(!fonts.missing.length, 'missing fonts: '+fonts.missing);
  hud.redraw();
  const query = new URLSearchParams(location.search), signedIn = query.get('scheme')==='dark', preselected = query.get('select');
  assert(innerWidth===Number(query.get('width')) && document.documentElement.dataset.art===query.get('theme') && document.documentElement.dataset.theme===query.get('scheme'),'unexpected viewport/theme');
  const initialId = preselected || (signedIn ? board.at(-2) : board[0]).id;
  assert(board.length===24 && ids().includes(initialId) && visible($('.h-sel'))===Boolean(preselected), 'wrong initial range or automatic selection');
  if (preselected) select(null);
  traverse(board,true);
  const initial = board.slice(0,3);
  render(initial); traverse(initial,false);
  // Discover the exact fit at this width from the rendered UI, not its CSS constants.
  let boundary = 3;
  for (let n=4;n<=24;n++) {
    const group=board.slice(0,n); render(group);
    if (visible(next())) { traverse(group,true); boundary=n-1; break; }
    traverse(group,false);
  }
  const seven=board.slice(0,7); render(seven); traverse(seven,7>boundary);
  render(board);
  const cap=ids().length;
  const partial=board.slice(0,cap*2+1);
  if(partial.length===cap*2+1) { render(partial); assert(traverse(partial,true).at(-1).length===1,'last page should have one card'); }
  render(board);
  const last=board.at(-1);
  hud.hover({kind:'player',id:last.id}); assert(!ids().includes(last.id),'hover changed page');
  select({kind:'player',id:last.id});
  assert(ids().includes(last.id) && $('.h-sel .sel')?.getAttribute('aria-label')===last.name,'stage selection not revealed');
  const scene=window.__ranked.scene;
  scene?.settle?.();
  const camera=() => {
    const state=scene?.cameraState?.(), feet=scene?.anchor?.({kind:'player',id:last.id,part:'feet'});
    assert(state && feet, 'no rendered stage camera');
    return [state.polar,state.azimuth,state.distance,feet.x,feet.y];
  };
  const beforePaging=camera(), panel=$('.h-sel .sel'), feed=$('.c-moves');
  prev().click();
  scene?.settle?.();
  const afterPaging=camera();
  assert(beforePaging.every((v,i) => Math.abs(v-afterPaging[i]) < (i<3 ? 0.0001 : 0.1)),
    'paging moved camera: '+JSON.stringify({beforePaging,afterPaging}));
  assert($('.h-sel .sel')===panel && $('.c-moves')===feed, 'paging replaced another panel');
  assert(!ids().includes(last.id) && $('.h-sel .sel')?.getAttribute('aria-label')===last.name,'manual paging changed selection');
  const work=cards()[0].querySelector('.h-work'); work.focus();
  const anchor=cards()[0].dataset.id;
  // Move the anchor into another standings page: keeping the same numeric
  // page is not enough to preserve the focused Work link through a refresh.
  const players=window.rosterBoard.players, old=players.findIndex(p=>p.id===anchor);
  const promoted=players[old], other=players[old-cap];
  [promoted.place,other.place]=[other.place,promoted.place];
  [promoted.rating,other.rating]=[other.rating,promoted.rating];
  for (const p of players) p.rating+=1;
  const refresh = () => window.__ranked.reloadBoard({inventory:false});
  await refresh();
  const refreshed=window.__ranked.s.ordered;
  assert(Number(cards().find(c=>c.dataset.id===anchor)?.querySelector('.count')?.textContent)===refreshed.find(p=>p.id===anchor).rating,'fresh score not rendered');
  const focused = () => document.activeElement.closest('.h-card')?.dataset.id;
  assert(focused()===anchor && document.activeElement.matches('.h-work') && !ids().includes(last.id),'refresh lost focus/place');
  // Native key events and a real viewport resize come from the check driver.
  const width=innerWidth, height=innerHeight;
  await window.rosterInput({width:width===1280?1440:1280,height});
  hud.redraw();
  assert(focused()===anchor && ids().includes(anchor),'resize lost focus/place');
  const before=page(refreshed,true), removed=refreshed.filter(p=>p.id!==anchor);
  window.rosterBoard.players=window.rosterBoard.players.filter(p=>p.id!==anchor);
  await refresh();
  const after=page(removed,true);
  assert(after.start<=before.start && after.end>=Math.min(before.start+1,removed.length) && ids().includes(focused()),'removed anchor lost nearest page/focus');
  await window.rosterInput({width,height}); hud.redraw();
  select(null); render(board);
  for(let i=0;!prev().disabled && i<board.length;i++) prev().click();
  assert(prev().disabled, 'could not reach first page');
  const tabTo = async selector => {
    for(let i=0;i<100;i++) {
      if(document.activeElement.matches(selector)) return;
      await window.rosterInput({key:'Tab'});
      assert(!document.activeElement.closest('.h-card') || ids().includes(focused()),'off-page card in tab order');
    }
    throw Error('not keyboard reachable: '+selector);
  };
  await tabTo('[aria-label="Next players"]');
  for(let i=0;!next().disabled && i<board.length;i++) {
    assert(document.activeElement===next(),'pager lost keyboard focus');
    const was=ids(); await window.rosterInput({key:'Enter'});
    assert(!same(was,ids()), 'Enter did not advance: '+ids());
    assert(strip().contains(document.activeElement) && !visible($('.h-sel')),'keyboard paging changed selection or lost focus');
  }
  await tabTo(`.h-card[data-id="${last.id}"]`);
  await window.rosterInput({key:'Enter'});
  assert($('.h-sel .sel')?.getAttribute('aria-label')===last.name && !location.hash,'keyboard selected wrong card');
  await window.rosterInput({key:'Escape'});
  await tabTo(`.h-card[data-id="${last.id}"] .h-work`);
  await window.rosterInput({key:'Enter'});
  for(let i=0;i<60 && !$('.tl-root');i++) await frame();
  assert(location.hash==='#work/'+last.id && $('.tl-root [role="dialog"]')?.getAttribute('aria-label')?.startsWith(last.name+':') && !visible($('.h-sel')), 'Work opened wrong player or selected a card');
  assert(!(window.__errors??[]).length,'JS errors: '+window.__errors);
  return {ok:true, boundary, capacity:cap};
}
