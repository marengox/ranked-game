// Pixel charts: the season LP chart and the per-player sparkline.
// The season chart is the tools panel's daily chart (src/hud/tools/chart.js) for all three players: a plot in the theme's
// chart colours, a thin dashed line at each rank floor that falls in range (marked at the left by the rank's pixel gem), one clean line per player
// in the player's colour (the slip a slope, each task a step up: series.path) with a pixel marker only at its end, a faint line at the latest closed day, and W1..Wn labels at
// each week's close. The x axis covers the days so far plus a little future (growing with the season), the y axis
// is fitted to the data (and to the floor just below the lowest line, so the rank you are in is always shown). There are no end labels:
// players are told apart by line colour, and keyHTML() (dot + name, for the panel's header row) names the colours. Hover shows
// the day, every player's LP and the day's change.
// s.chart (src/data/derive.js): { total, closed, lo, hi, dates, xlabels: [{ i, text, date }], bands, series: [{ id, name,
// values, net, placing, path, offset }] }: series values (LP at each day's close) and net (each day's change) start at day index
// "offset"; path ([[x, lp]], x in days) is the line itself and may be absent (then the values are joined day to day).
// Put chartHTML() / sparkHTML(id) in markup, then call mountCharts(root, s) after render and on resize.
// Charts are drawn on a coarse pixel grid (one chart pixel = --chart-px screen px) and styled through CSS variables
// read from the chart element (set by themes/<theme>.css):
//   --chart-px --chart-bg --chart-grid --chart-future --chart-outline
//   --p-ben --p-cleo --p-ada (line colours), --spark (sparkline colour)
import { esc, UP, fmt, $$ } from './dom.js';
import { svg } from '../pixel/engine.js';
import { gem } from '../assets/icons/index.js';
import { spotlight } from '../data/stage-roster.js';

export const chartHTML = (cls = '') => `<div class="pchart ${cls}"></div>`;
export const sparkHTML = (id, cls = '') => `<div class="pspark ${cls}" data-id="${esc(id)}"></div>`;

// The season chart draws at most CHART_LINES players: the top of the standings plus the viewer (src/data/stage-roster.js);
// more lines than that are an unreadable tangle and an unbounded key. hidden: how many players were left out.
export const CHART_LINES = 5;
export function seasonChart(ch, me) {
  if (!ch) return ch;
  const series = spotlight(ch.series ?? [], { me, limit: CHART_LINES });
  return { ...ch, series, hidden: (ch.series?.length ?? 0) - series.length };
}
// The colour key for the chart's header row: a dot in each player's line colour and the name, tiny; "+N" when players are left out.
export const keyHTML = (ch) => '<span class="pc-key">' + (ch?.series ?? []).map((sr) => '<span data-id="' + esc(sr.id) + '"><i style="background:var(--p-' + esc(sr.id) + ')"></i>' + esc(UP(sr.name)) + '</span>').join('')
  + (ch?.hidden > 0 ? '<span class="pc-more" title="' + ch.hidden + ' more players are not drawn: the chart shows the top of the standings and you">+' + ch.hidden + '</span>' : '') + '</span>';

const css = (cs, name, dflt) => (cs.getPropertyValue(name) || '').trim() || dflt;

function pixelsToSvg(W, H, cells, under = '') {
  let r = '';
  for (let y = 0; y < H; y++) {
    let x = 0;
    while (x < W) {
      const c = cells.get(y * W + x);
      if (!c) { x++; continue; }
      let x2 = x + 1; while (x2 < W && cells.get(y * W + x2) === c) x2++;
      r += `<rect x="${x}" y="${y}" width="${x2 - x}" height="1" fill="${c}"/>`;
      x = x2;
    }
  }
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="none" shape-rendering="crispEdges" aria-hidden="true">${under}${r}</svg>`;
}

function line(put, x0, y0, x1, y1, c) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let e = dx + dy;
  for (;;) { put(x0, y0, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
}


// ---- pure helpers (tested in test/hud-chart.test.js)

// The x and y extent of the season chart. x: the days so far plus a little future that grows with the season (never past
// the season's last day). y: the data's range with some air, widened down to the rank floor under the lowest value (the
// rank you are in) and up to the next floor above the highest value when it is near, never narrower than MIN_SPAN LP.
export const MIN_SPAN = 40;
export function chartScale(ch) {
  const closed = Math.max(0, ch.closed ?? 0), total = Math.max(1, ch.total ?? 1);
  const days = Math.max(2, Math.min(total, closed + Math.max(4, Math.ceil(closed * 0.15))));
  const vals = ch.series.flatMap((sr) => [...sr.values, ...(sr.path ?? []).map((p) => p[1])]).filter(Number.isFinite);
  const floors = (ch.bands ?? []).map((b) => b.value).sort((a, b) => a - b);
  let lo = ch.lo ?? 0, hi = ch.hi ?? MIN_SPAN;
  if (vals.length) {
    const min = Math.min(...vals), max = Math.max(...vals), span = Math.max(max - min, 1);
    const under = floors.filter((f) => f <= min).at(-1), over = floors.find((f) => f > max);
    lo = Math.min(min - span * 0.06, under ?? Infinity, min - 3);
    hi = Math.max(max + span * 0.08, max + 3);
    if (over !== undefined && over - max <= Math.max(15, span * 0.5)) hi = Math.max(hi, over + 3);
    if (hi - lo < MIN_SPAN) { const mid = (hi + lo) / 2; lo = mid - MIN_SPAN / 2; hi = mid + MIN_SPAN / 2; }
  }
  return { days, lo, hi, floors: (ch.bands ?? []).filter((b) => b.value >= lo && b.value <= hi) };
}

// The rank gems at the left, one per floor line (the same sprites as the rest of the HUD, rank 0..7). A gem is GEM_W x GEM_H
// sprite pixels; it is drawn at a whole-number scale: 2 when the closest two floors are at least GEM_H * 2 + 4 px apart on a
// plot plotH px high, else 1 (never blurred, never overlapping its neighbour).
export const GEM_W = 12, GEM_H = 11;
export function gemScale(floors, lo, hi, plotH) {
  const vs = floors.map((b) => b.value).sort((a, b) => a - b);
  let gap = Infinity; for (let k = 1; k < vs.length; k++) gap = Math.min(gap, vs[k] - vs[k - 1]);
  const px = gap === Infinity || hi <= lo ? Infinity : gap / (hi - lo) * plotH;
  return px >= GEM_H * 2 + 4 ? 2 : 1;
}
const gems = new Map();
const gemSprite = (rank) => { const r = Math.max(0, Math.min(7, rank)); if (!gems.has(r)) gems.set(r, svg(gem(r))); return gems.get(r); };
// One gem per floor, vertically centred on the floor's line (tops are whole px: ys are the lines' centres, px from the plot's top).
export const floorGemsHTML = (floors, ys, k) => floors.map((b, n) => '<span data-rank="' + b.rank + '" title="' + esc(b.name) + '" style="top:' + Math.round(ys[n] - GEM_H * k / 2) + 'px">' + gemSprite(b.rank) + '</span>').join('');

// A player's LP at day index i, and the day's net change (the server's own when the series has it, else the step from the day before; null on the first day).
export function dayValue(sr, i) {
  const j = i - (sr.offset ?? 0), v = sr.values[j];
  const change = Number.isFinite(sr.net?.[j]) ? sr.net[j] : Number.isFinite(v) && j > 0 && Number.isFinite(sr.values[j - 1]) ? v - sr.values[j - 1] : null;
  return { lp: v, change, placing: Boolean(sr.placing?.[j]) };
}

// The points a player's line passes through, in chart days: Model F's path (a slope for the slip, a step per task), else LP day to day.
export const seriesPoints = (sr) => (sr.path?.length > 1 ? sr.path : sr.values.map((v, i) => [i + (sr.offset ?? 0), v])).filter(([x, v]) => Number.isFinite(x) && Number.isFinite(v));

function drawSeason(el, s) {
  const ch = s.chart;
  el.innerHTML = '<div class="pc-y"></div><div class="pc-plot"><div class="pc-svg"></div><div class="pc-hair"></div><div class="pc-dots"></div><div class="pc-tip"></div></div><div></div><div class="pc-x"></div>';
  const plot = el.querySelector('.pc-plot'), cs = getComputedStyle(el);
  const px = parseFloat(css(cs, '--chart-px', '2')) || 2;
  const { days, lo, hi, floors } = chartScale(ch);
  // the gem gutter's width (whole gem pixels) is set before the plot is measured; the plot's height does not depend on it
  const gk = gemScale(floors, lo, hi, plot.clientHeight);
  el.style.setProperty('--gem-w', GEM_W * gk + 'px');
  if (!plot.clientWidth || !plot.clientHeight) return;
  const W = Math.max(24, Math.floor(plot.clientWidth / px)), H = Math.max(16, Math.floor(plot.clientHeight / px));
  const padX = 3, padY = 3;
  const fx = (i) => padX + Math.round(i * (W - 1 - 2 * padX) / Math.max(1, days - 1));
  const fy = (v) => padY + Math.round((hi - v) / (hi - lo) * (H - 1 - 2 * padY));
  const pctX = (i) => (fx(i) + 0.5) / W * 100, pctY = (v) => (fy(v) + 0.5) / H * 100;
  const cells = new Map(), put = (x, y, c) => { if (x >= 0 && y >= 0 && x < W && y < H) cells.set(y * W + x, c); };
  const bg = css(cs, '--chart-bg', '');
  const grid = css(cs, '--chart-grid', 'rgba(128,128,128,.5)');
  const under = bg ? '<rect width="' + W + '" height="' + H + '" fill="' + bg + '"/>' : '';
  // the future: a faint tint right of the latest closed day
  const fut = css(cs, '--chart-future', '');
  const nowX = ch.closed ? fx(ch.closed - 1) : -1;
  let tint = '';
  if (fut && ch.closed && nowX + 2 < W) tint = '<rect x="' + (nowX + 2) + '" y="0" width="' + (W - nowX - 2) + '" height="' + H + '" fill="' + fut + '" fill-opacity=".35"/>';
  // week ticks along the bottom edge, rank floors as thin dashed lines, the latest closed day as a dotted vertical line
  const marks = (ch.xlabels ?? []).filter((m) => m.i < days);
  for (const m of marks) for (let y = H - 3; y < H; y++) put(fx(m.i), y, grid);
  for (const b of floors) {
    const y = fy(b.value);
    for (let x = 0; x < W; x++) if (x % 5 < 3) put(x, y, grid);
  }
  if (ch.closed) for (let y = 0; y < H; y += 2) put(nowX, y, grid);
  // one clean line per player, last player first so the leader draws on top; the end marker is the only marker
  const ring = bg || css(cs, '--chart-outline', '');
  for (const sr of [...ch.series].reverse()) {
    const c = css(cs, '--p-' + sr.id, '#fff');
    const pts = seriesPoints(sr).map(([i, v]) => [fx(i), fy(v)]);
    for (let i = 1; i < pts.length; i++) line(put, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], c);
    if (!pts.length) continue;
    const [x, y] = pts.at(-1);
    if (ring) for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) if (Math.abs(dx) === 2 || Math.abs(dy) === 2) put(x + dx, y + dy, ring);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) put(x + dx, y + dy, c);
  }
  plot.querySelector('.pc-svg').innerHTML = pixelsToSvg(W, H, cells, under + tint);
  el.querySelector('.pc-y').innerHTML = floorGemsHTML(floors, floors.map((b) => (fy(b.value) + 0.5) / H * plot.clientHeight), gk);
  // week labels: render them all, measure the widest as styled, then keep every step-th so none touch
  const xs = el.querySelector('.pc-x');
  xs.innerHTML = marks.map((m, n) => '<span data-n="' + n + '" class="' + (m.i < ch.closed ? 'closed' : 'open') + '" title="' + esc(m.date ?? '') + '" style="left:' + pctX(m.i) + '%">' + esc(m.text) + '</span>').join('');
  if (marks.length > 1) {
    const labelW = Math.max(...[...xs.children].map((e) => e.getBoundingClientRect().width)) + 6;
    const spacing = plot.clientWidth * (marks[1].i - marks[0].i) / Math.max(1, days - 1);
    const step = Math.max(1, Math.ceil(labelW / Math.max(1, spacing)));
    if (step > 1) [...xs.children].forEach((e) => { if (+e.dataset.n % step) e.remove(); });
  }
  // hover: nearest closed day, its date, every player's LP and the day's change
  const hair = plot.querySelector('.pc-hair'), tip = plot.querySelector('.pc-tip'), dots = plot.querySelector('.pc-dots');
  const off = () => { hair.classList.remove('on'); tip.classList.remove('on'); dots.innerHTML = ''; };
  const move = (e) => {
    if (!ch.closed) return;
    const r = plot.getBoundingClientRect();
    const fr = (e.clientX - r.left) / r.width * W;
    let i = 0; for (let k = 0; k < ch.closed; k++) if (Math.abs(fx(k) - fr) < Math.abs(fx(i) - fr)) i = k;
    hair.style.left = pctX(i) + '%'; hair.classList.add('on');
    const rows = ch.series.map((sr) => ({ sr, ...dayValue(sr, i) })).filter((x) => Number.isFinite(x.lp)).sort((a, b) => b.lp - a.lp);
    const date = ch.dates?.[i] ? new Date(ch.dates[i] + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';
    const change = (x) => (x.change === null ? '<i></i>' : '<i class="' + (x.change >= 0 ? 'up' : 'dn') + '">' + (x.change > 0 ? '+' : x.change < 0 ? '\u2212' : '\u00b1') + fmt(Math.abs(x.change), 1) + '</i>');
    tip.innerHTML = '<b>' + esc(UP(date)) + ' <em>DAY ' + (i + 1) + '</em></b>' + rows.map((x) => '<div><span style="color:var(--p-' + x.sr.id + ')">' + esc(UP(x.sr.name)) + '</span><span>' + fmt(x.lp, 1) + '</span>' + change(x) + '</div>').join('');
    dots.innerHTML = rows.map((x) => '<span style="left:' + pctX(i) + '%;top:' + pctY(x.lp) + '%;background:var(--p-' + x.sr.id + ')"></span>').join('');
    tip.classList.add('on');
    const left = pctX(i) / 100 * r.width;
    tip.style.left = Math.max(0, Math.min(r.width - tip.offsetWidth, left > r.width / 2 ? left - tip.offsetWidth - 10 : left + 10)) + 'px';
    // out of the lines' way: in the plot's top half when the day's points are in the bottom half, else in the bottom half
    const mean = rows.reduce((a, x) => a + pctY(x.lp), 0) / Math.max(1, rows.length);
    tip.style.top = (mean > 50 ? 4 : Math.max(4, r.height - tip.offsetHeight - 4)) + 'px';
  };
  plot.onpointermove = move; plot.onpointerdown = move;
  plot.onpointerleave = off;
}

function drawSpark(el, s) {
  const p = s.players.find((x) => x.id === el.dataset.id);
  if (!p || p.spark.length < 2) { el.innerHTML = ''; return; }
  const cs = getComputedStyle(el), px = parseFloat(css(cs, '--chart-px', '2')) || 2;
  if (!el.clientWidth || !el.clientHeight) return;
  const W = Math.max(8, Math.floor(el.clientWidth / px)), H = Math.max(5, Math.floor(el.clientHeight / px));
  const c = css(cs, '--spark', '') || css(cs, `--p-${p.id}`, '#fff');
  const lo = Math.min(...p.spark), hi = Math.max(...p.spark);
  const fx = (i) => 1 + Math.round(i * (W - 3) / (p.spark.length - 1)), fy = (v) => 1 + Math.round((hi - v) / ((hi - lo) || 1) * (H - 3));
  const cells = new Map(), put = (x, y, col) => { if (x >= 0 && y >= 0 && x < W && y < H) cells.set(y * W + x, col); };
  for (let i = 1; i < p.spark.length; i++) line(put, fx(i - 1), fy(p.spark[i - 1]), fx(i), fy(p.spark[i]), c);
  const lx = fx(p.spark.length - 1), ly = fy(p.spark.at(-1));
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) put(lx + dx, ly + dy, c);
  el.innerHTML = pixelsToSvg(W, H, cells);
}

export function mountCharts(root, s) {
  $$('.pchart', root).forEach((el) => drawSeason(el, s));
  $$('.pspark', root).forEach((el) => drawSpark(el, s));
}
