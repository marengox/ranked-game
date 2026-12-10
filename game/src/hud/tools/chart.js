// The daily LP chart of a player, in the HUD's colours: the LP line over the season's days with the rank floors behind it, and under it
// a strip with each day's LP gained (up), lost (down) and raid wins. The line steps at each task and at the close (src/data/lp-events.js
// lpPath), ending each day on the day's LP; with no task list it joins the days. A W1..Wn label at each week's close. Plain SVG with
// crisp edges, coloured by the theme's variables. Pure: returns markup.
//   player.days: [{ day, lp, band, change, gain, close, placing }] (the board's players[].days), player.events: [{ at, kind, ref, lp }]
import { esc } from '../dom.js';
import { rn, f1, dayMonth } from './model.js';
import { weekOfDay } from '../../game/week.js';
import { lpPath, signed } from '../../data/lp-events.js';
const num = (x) => (Number.isFinite(x) ? x : null);
const nowOf = (board) => board.now ?? board.asOf ?? board.generatedAt ?? null;

// A day's parts: LP from the task lines, the close line, the raid win and the net (delta + raid); null where the board has no lines.
export function dayParts(d) {
  const raid = num(d.raid) ?? 0;
  return { gain: num(d.gain), drift: num(d.drift) ?? 0, close: num(d.close), raid: raid > 0 ? raid : 0, net: num(d.change) ?? ((num(d.delta) ?? 0) + (raid > 0 ? raid : 0)) };
}

export function dailyChartSvg(player, board, { width = 640, height = 190, selected = null } = {}) {
  const days = player.days ?? [];
  if (!days.length) return '<p class="tl-empty">No days yet.</p>';
  const W = Math.max(260, width), H = height, L = 40, T = 10, B = 20, STRIP = 40, GAP = 8;
  const top = H - B - STRIP - GAP; // the LP panel's bottom
  const bands = board.rules.bands, ranks = board.rules.ranks;
  const path = lpPath(days, player.events ?? [], { until: nowOf(board) });
  const lpMax = Math.max(bands[1], ...days.map((d) => d.lp), ...path.map((p) => p[1]), ...(player.next ? [player.next.floor] : [])) + 8;
  const y = (v) => Math.round(T + (lpMax - v) / lpMax * (top - T));
  const parts = days.map(dayParts);
  // the strip: what the day's lines (tasks and the close) added up to, up or down
  const moved = parts.map((p) => (p.gain === null ? p.net - p.raid : p.gain + (p.close ?? 0)));
  const cap = Math.max(10, ...moved.map((m) => Math.abs(m)));
  const zero = top + GAP + STRIP / 2;
  const ys = (v) => Math.round(zero - v / cap * (STRIP / 2 - 1));
  const n = days.length, band = (W - L) / n, bw = Math.max(2, Math.min(18, Math.round(band * 0.6)));
  const cx = (i) => Math.round(L + (i + 0.5) * band);
  let g = '';
  // rank floors: every line, and a label where there is room for it (from the bottom up)
  let lastLabel = Infinity;
  bands.forEach((v, i) => {
    if (v > lpMax) return;
    g += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/>`;
    if (lastLabel - y(v) < 18) return;
    lastLabel = y(v);
    g += `<text x="${L - 6}" y="${y(v) + 6}" text-anchor="end">${esc(String(ranks[i + 1]).slice(0, 4).toUpperCase())}</text>`;
  });
  g += `<line x1="${L}" x2="${W}" y1="${zero}" y2="${zero}" class="grid"/>`;
  days.forEach((d, i) => {
    const x = Math.round(cx(i) - bw / 2), p = parts[i];
    const up = Math.max(0, moved[i]), down = Math.min(0, moved[i]);
    if (up > 0.05) g += `<rect class="lane" x="${x}" y="${Math.min(ys(up), zero)}" width="${bw}" height="${Math.max(1, zero - ys(up))}"/>`;
    if (down < -0.05) g += `<rect class="decay" x="${x}" y="${zero}" width="${bw}" height="${Math.max(1, ys(down) - zero)}"/>`;
    if (p.raid) g += `<rect class="raid" x="${x}" y="${ys(Math.min(cap, p.raid))}" width="${bw}" height="${Math.max(1, zero - ys(Math.min(cap, p.raid)))}" opacity="0.85"/>`;
    const week = weekOfDay(d.day, board);
    if (week === d.day) {
      const wk = player.weeks?.find((w) => w.week === d.day);
      const label = `W${wk?.label ?? ''}`;
      g += `<text x="${cx(i)}" y="${H - 4}" text-anchor="middle" data-week="${esc(d.day)}"${selected && weekOfDay(selected, board) === d.day ? ' class="on"' : ''}>${esc(label)}</text>`;
    }
    g += `<rect class="hit" data-day="${esc(d.day)}" data-week="${esc(week)}" x="${Math.round(L + i * band)}" y="${T}" width="${Math.ceil(band)}" height="${H - T - B}" fill="transparent" tabindex="0" role="button" aria-label="${esc(dayMonth(d.day))}: ${rn(d.lp)} LP"/>`;
  });
  const px = (x) => cx(x);
  g += `<path class="rating" d="${path.map(([x, v], k) => `${k ? 'L' : 'M'}${px(x)} ${y(v)}`).join(' ')}"/>`;
  if (selected) { const i = days.findIndex((d) => d.day === selected); if (i >= 0) g += `<rect class="dot" x="${cx(i) - 3}" y="${y(days[i].lp) - 3}" width="6" height="6"/>`; }
  else { const [x, v] = path.at(-1); g += `<rect class="dot" x="${px(x) - 3}" y="${y(v) - 3}" width="6" height="6"/>`; }
  return `<svg class="tl-chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="${esc(player.name)}: daily LP" shape-rendering="crispEdges">${g}</svg>`;
}

// The line under the chart that says what one day was.
export function dayReadout(player, board, day) {
  const d = (player.days ?? []).find((x) => x.day === day);
  if (!d) return '';
  const head = `<b>${esc(dayMonth(d.day).toUpperCase())}</b>`;
  const rank = esc(board.rules.ranks[Math.min(d.band ?? 0, board.rules.ranks.length - 1)]);
  const p = dayParts(d);
  const parts = p.gain === null ? [`${signed(p.net)} LP`]
    : [`${signed(p.gain)} from tasks`, ...(Math.abs(p.drift) >= 0.05 ? [`${signed(p.drift)} from teammates' progress`] : []), ...(!d.open && Math.abs(p.close ?? 0) >= 0.005 ? [`${signed(p.close)} at the close`] : []), ...(d.penalty < 0 ? [`${signed(d.penalty)} penalties`] : []), ...(p.raid ? [`raid +${f1(p.raid)}`] : []), `net ${signed(p.net)}`];
  // Each figure stays with its label (non-breaking spaces): a line breaks only between the parts, never inside "net +10.8".
  const keep = (s) => s.replace(/ /g, '\u00a0');
  return `${head} ${[...parts, `LP ${f1(d.lp)} (${rank})`].map(keep).join(' · ')}`;
}
