// The whole team on one page: every player in standings order (place, portrait, name, rank, LP, today's and this week's
// change), with a filter. Opened from the button by the player cards; picking a row selects that player on the stage.
// Coloured only by the season's theme variables, like the tools panel. Escape, the scrim or ✕ closes it.
import { esc, UP, fmt, tierAbbr, $, $$ } from './dom.js';
import { gemSvg, portraitHtml } from './art.js';

const move = (x) => (x === null || x === undefined ? '-' : Math.abs(x) < 0.05 ? '±0' : `${x > 0 ? '▲' : '▼'}${fmt(Math.abs(x), Math.abs(x) < 10 ? 1 : 0)}`);
const moveCls = (x) => (x === null || x === undefined || Math.abs(x) < 0.05 ? '' : x > 0 ? 'up' : 'dn');

export const rosterRows = (players, me, query = '') => {
  const q = query.trim().toLowerCase();
  return players.filter((p) => !q || p.name.toLowerCase().includes(q) || String(p.rankName ?? '').toLowerCase().includes(q));
};

const row = (p, i, me, selected) => `<li><button type="button" class="rp-row${p.id === me ? ' me' : ''}${p.id === selected ? ' on' : ''}" data-id="${esc(p.id)}" style="--pc:var(--p-${esc(p.id)})"
  aria-label="${esc(p.name)}, place ${p.rankPlace ?? i + 1}, ${esc(p.rankName)}, ${fmt(p.rating, 1)} LP">
  <span class="rp-place">${p.rankPlace ?? i + 1}</span>
  <span class="rp-face">${portraitHtml(p.id)}</span>
  <span class="rp-name">${esc(UP(p.name))}${p.id === me ? ' <em>(YOU)</em>' : ''}</span>
  <span class="rp-rank"><span class="gem">${gemSvg(p.rank)}</span>${esc(tierAbbr(p.rankName))}</span>
  <span class="rp-lp"><b>${Math.round(p.rating)}</b> LP</span>
  <span class="rp-mv">TODAY <b class="${moveCls(p.lastDay?.change)}">${move(p.lastDay?.change)}</b></span>
  <span class="rp-mv">${p.placing ? '<b>PLACING</b>' : `WEEK <b class="${moveCls(p.weekNet)}">${move(p.weekNet)}</b>`}</span>
</button></li>`;

// host: an element to fill (the HUD root). Returns close().
export function openRosterPage(host, { s, me, selected, onPick }) {
  const el = document.createElement('div');
  el.className = 'rp-root';
  el.innerHTML = `<div class="rp-scrim"></div><section class="box rp" role="dialog" aria-modal="true" aria-label="All players">
    <header class="rp-head"><h2>ALL PLAYERS <span>${s.ordered.length}</span></h2>
      <input type="search" class="rp-find" placeholder="Find a player" aria-label="Find a player" autocomplete="off">
      <button type="button" class="rp-x" aria-label="Close">✕</button></header>
    <ol class="rp-list scroll"></ol></section>`;
  host.append(el);
  const list = $('.rp-list', el), find = $('.rp-find', el);
  const draw = () => {
    const rows = rosterRows(s.ordered, me, find.value);
    list.innerHTML = rows.length ? rows.map((p) => row(p, s.ordered.indexOf(p), me, selected)).join('') : '<li class="rp-none">NO PLAYER MATCHES.</li>';
  };
  draw();
  const close = () => { removeEventListener('keydown', onKey, true); el.remove(); opener?.focus?.({ preventScroll: true }); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const opener = document.activeElement;
  addEventListener('keydown', onKey, true);
  find.addEventListener('input', draw);
  el.addEventListener('click', (e) => {
    if (e.target.closest('.rp-x') || e.target.classList.contains('rp-scrim')) { close(); return; }
    const r = e.target.closest('.rp-row');
    if (r) { close(); onPick(r.dataset.id); }
  });
  // open on the viewer's own row
  requestAnimationFrame(() => { ($('.rp-row.on', list) ?? $('.rp-row.me', list))?.scrollIntoView({ block: 'center' }); find.focus({ preventScroll: true }); });
  return close;
}
