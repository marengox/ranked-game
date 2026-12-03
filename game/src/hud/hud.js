// The HUD: every piece of the old overview, themed per season, over the 3D canvas.
//   season / week / weeks left; the leader (LP, rank, gap to the others); the LP chart (daily, eight ranks); the three
//   player cards (LP, rank, sparkline, gap to next rank, today's net LP change, this week's, or PLACING in a season's first days); the raid
//   boss (the month's themed boss, HP from progress on the month's goals, src/game/raid.js); this week's scored
//   items. Selection panels live in player-panel.js and boss-panel.js.
// The panels sit on the edges; the HUD measures them and reports how much of the viewport they cover through
// onLayout(insets), so the scene can frame the stage in the free area between them (scene.setInsets).
import './hud.css';
import './themes/haunted.css';
import './themes/glacier.css';
import './themes/meadow.css';
import './themes/volcano.css';
import { esc, UP, fmt, tierAbbr, monthName, $, $$, wait } from './dom.js';
import { gameZone, zoneAbbr } from '../data/zone.js';
import { gemSvg, portraitHtml } from './art.js';
import { chartHTML, sparkHTML, keyHTML, mountCharts, seasonChart } from './charts.js';
import { spotlight } from '../data/stage-roster.js';

// The leader's gap list: the next challengers plus the viewer, then "+N MORE"; the full standings are on the player cards.
const VS_LIMIT = 8;
import { openPlayerPanel } from './player-panel.js';
import { openBossPanel } from './boss-panel.js';
import { uiIcon } from '../assets/icons/ui.js';

const TYPEC = { L: '#b03a22', M: '#4a58d0', S: '#1f7a48', none: '#5a5470', Qualified: '#8f6510', Meeting: '#8040b8', Reply: '#177a74', Outreach: '#2d6cdf', Deal: '#b85414', Shipped: '#2a7a3a' };
const PILL = { L: 'L', M: 'M', S: 'S', none: '-', Qualified: 'QUAL', Meeting: 'MEET', Reply: 'REPLY', Outreach: 'OUT', Deal: 'DEAL', Shipped: 'SHIP' };
// An LP move on a player card: ▲6.7 / ▼2.1 (one decimal under 10), ±0 when nothing moved.
const moveText = (x) => (x === null || x === undefined ? '-' : Math.abs(x) < 0.05 ? '±0' : `${x > 0 ? '▲' : '▼'}${fmt(Math.abs(x), Math.abs(x) < 10 ? 1 : 0)}`);
const moveClass = (x) => (x === null || x === undefined || Math.abs(x) < 0.05 ? '' : x > 0 ? 'up' : 'dn');
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function countUp(el) {
  const to = +el.dataset.count, dec = +(el.dataset.dec || 0), t0 = performance.now(), dur = 900;
  if (reduced()) { el.textContent = to.toFixed(dec); return; }
  const step = (t) => { const k = Math.max(0, Math.min(1, (t - t0) / dur)); el.textContent = (to * k).toFixed(dec); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

export function createHud(root, { onSelect, onLayout }) {
  let S = null, ctx = {}, selected = null, closePanel = null, msgToken = 0, lastInsets = '', ro = null;

  let first = 0, capacity = 0, anchor = null;

  // The boss plate: its name, its HP (1 - the mean progress on the month's goals), the state, the goals and the days left.
  const bossPlate = (s) => {
    const b = s.boss;
    if (!b) return '';
    const pct = b.idle ? 100 : Math.round((b.hp ?? 0) * 100);
    const state = { live: `${pct}% HP`, beaten: 'BEATEN', lost: 'ESCAPED', upcoming: 'ARRIVES SOON', idle: 'NO GOALS SET' }[b.status];
    const sub = { live: `${b.daysLeft ?? '?'} DAYS LEFT`, beaten: `${b.total} OF ${b.total} GOALS`, lost: `${b.done} OF ${b.total} GOALS`, upcoming: `${UP(monthName(b.month).slice(0, 3))} 1`, idle: 'RESTING' }[b.status];
    const line = b.idle ? 'No goals this month: no fight.' : `${b.done} of ${b.total} goal${b.total === 1 ? '' : 's'} beaten · ${Math.round(b.progress * 100)}% progress`;
    return `<button type="button" class="box h-boss st-${b.status}" data-kind="boss" data-id="${esc(b.boss.id)}" aria-label="Raid boss ${esc(b.boss.name)}: ${esc(state)}">
      <div class="hud-top"><span>${esc(UP(b.short))}</span><span class="lv">${esc(UP(monthName(b.month).slice(0, 3)))} RAID</span></div>
      <div class="hp boss-hp" role="img" aria-label="${b.idle ? 'No fight this month' : `${pct}% health left`}"><span class="trk"><i style="--w:${pct}%;--hpc:${b.idle ? '#8a8a9a' : '#e2484a'}"></i></span><span class="state">${esc(state)}</span></div>
      <p class="goal" title="${esc(line)}">${esc(line)}</p>
      <div class="hud-sub"><span>${esc(sub)}</span>${b.idle ? '' : `<b>+${s.raid} LP A GOAL</b>`}</div></button>`;
  };

  // The card is a div with role=button (not a <button>) because the WORK link under the portrait is interactive too, and a button cannot hold one.
  const workLink = (p, mine) => { const t = mine ? 'Your work: daily LP, match history, what scored' : `${p.name}'s work and match history`; return `<a class="h-work" href="#work/${esc(p.id)}" title="${esc(t)}" aria-label="${esc(t)}">${uiIcon('work')}<span>WORK</span></a>`; };
  const card = (p, me) => `<div class="box h-card${me === p.id ? ' me' : ''}" role="button" tabindex="0" data-kind="player" data-id="${esc(p.id)}" style="--pc:var(--p-${esc(p.id)})" aria-label="${esc(p.name)}, ${esc(p.rankName)}, ${fmt(p.rating, 1)} LP">
    <div class="fcol"><div class="face">${portraitHtml(p.id)}</div>${workLink(p, me === p.id)}</div>
    <div class="body">
      <div class="hud-top"><span>${esc(UP(p.name))}</span><span class="lv"><span class="gem">${gemSvg(p.rank)}</span>${esc(tierAbbr(p.rankName))}</span></div>
      <div class="hud-mid"><span><b class="count" data-count="${p.rating}" data-dec="0">${Math.round(p.rating)}</b><small>LP</small></span>${sparkHTML(p.id)}</div>
      <div class="hp exp"><span class="tag">EXP</span><span class="trk"><i style="--w:${(p.xp * 100).toFixed(1)}%;--hpc:#4aa8f8"></i></span><span class="to">${p.toNext ? `${esc(tierAbbr(p.toNext.rankName))} ${fmt(p.toNext.gap, 1)}` : 'MAX'}</span></div>
      <div class="hud-stats"><span>TODAY <b class="${moveClass(p.lastDay?.change)}">${moveText(p.lastDay?.change)}</b></span>${p.placing ? '<span class="placing" title="Placement: no slip yet, LP only climbs">PLACING</span>' : `<span>THIS WK <b class="${moveClass(p.weekNet)}">${moveText(p.weekNet)}</b></span>`}</div>
    </div></div>`;

  // Keep IDs, not indices, across a standings refresh. Focus may be on either action
  // of a card, or on a pager button; remember which before replacing any DOM.
  function rosterFocus() {
    const el = root.ownerDocument?.activeElement;
    if (!el?.closest('.h-players') || !root.contains(el)) return null;
    const id = el.closest('.h-card')?.dataset.id;
    return { id, work: el.matches('.h-work'), step: el.dataset.step };
  }

  function updateRoster({ focus = rosterFocus(), reveal, step = 0, force = false } = {}) {
    const strip = $('.h-players', root);
    if (!strip) return;
    const cards = $('.h-roster-cards', strip), pager = $('.h-roster-nav', strip);
    const players = S.ordered, total = players.length;
    // CSS resolves the implicit track minimum in pixels (including themed borders and font size).
    const style = getComputedStyle(cards), gap = parseFloat(style.columnGap), min = parseFloat(style.gridAutoColumns);
    const fit = (width) => Math.max(1, Math.floor((width + gap) / (min + gap)));
    pager.hidden = total <= fit(strip.clientWidth);
    const size = Math.min(Math.max(total, 1), fit(cards.getBoundingClientRect().width));
    const id = reveal ?? focus?.id ?? anchor;
    const index = players.findIndex((p) => p.id === id);
    const last = Math.max(0, Math.ceil(total / size) - 1);
    const page = Math.min(last, Math.max(0, Math.floor((index < 0 ? first : index) / size) + step));
    if (!force && size === capacity && first === page * size) return;

    first = page * size; capacity = size; anchor = players[first]?.id;
    cards.style.setProperty('--slots', size);
    cards.innerHTML = players.slice(first, first + size).map((p) => card(p, ctx.me)).join('');
    const visible = $$('.h-card', cards);
    for (const el of visible) el.classList.toggle('on', selected?.kind === 'player' && selected.id === el.dataset.id);
    const prev = $('button[data-step="-1"]', pager), next = $('button[data-step="1"]', pager);
    prev.disabled = page === 0; next.disabled = page === last;
    $('output', pager).textContent = total ? `Players ${first + 1}–${Math.min(first + size, total)} of ${total}` : 'No players';
    mountCharts(cards, S);
    if (focus) {
      let target;
      if (focus.step && !pager.hidden) {
        target = focus.step === '-1' ? prev : next;
        if (target.disabled) target = target === prev ? next : prev;
      } else {
        target = visible.find((el) => el.dataset.id === focus.id) ?? visible[0];
        if (focus.work && target) target = $('.h-work', target);
      }
      target?.focus({ preventScroll: true });
    }
  }

  const vsList = (vs) => spotlight(vs, { me: ctx.me, limit: VS_LIMIT });
  const leader = (s) => {
    const { leader: l, season } = s;
    const at = s.board.dayClosesAt ?? s.board.closesAt;
    const closes = at ? `LP MOVES ${new Date(at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: gameZone() }).toUpperCase()} ${zoneAbbr(at)}` : '';
    return `<div class="box c-lead"><div class="mh"><span>${esc(UP(season.name))}</span><span class="wk"><span>WEEK ${season.weekNumber}/${season.totalWeeks} · ${season.weeksLeft} LEFT</span>${closes ? `<span>${esc(closes)}</span>` : ''}</span></div>
      <div class="lead-row"><div class="lead-face">${portraitHtml(l.id)}</div><div>
        <div class="lead-name">LEADER ${esc(UP(l.name))}</div>
        <div class="lead-lp"><b class="count" data-count="${l.rating}" data-dec="0">${Math.round(l.rating)}</b>LP <span class="lead-rank"><span class="gem">${gemSvg(l.rank)}</span>${esc(UP(l.rankName))}</span></div>
        <div class="lead-vs">${vsList(l.vs).map((v) => `<span${v.id === ctx.me ? ' class="me"' : ''}><b>▲${fmt(v.gap, 1)}</b> VS ${esc(UP(v.name))}</span>`).join('')}${l.vs.length > VS_LIMIT ? `<span class="more">+${l.vs.length - vsList(l.vs).length} MORE</span>` : ''}</div></div></div></div>`;
  };

  const moves = (s) => `<div class="box c-moves"><div class="mh"><span>THIS WEEK</span><span>${s.items.length} MOVE${s.items.length === 1 ? '' : 'S'}</span></div>
    <ul class="scroll">${s.moves.length ? s.moves.map((i) => {
    const who = s.players.find((p) => p.id === i.player);
    return `<li style="--pc:var(--p-${esc(i.player)})" title="${esc(i.title)}"><span class="cur">▶</span><span class="who">${esc(UP(who?.name ?? i.player))}</span><span class="t">${esc(i.title)}</span><span class="pill" style="--tc:${TYPEC[i.type] ?? '#586a86'}">${esc(PILL[i.type] ?? UP(i.type).slice(0, 5))}</span><span class="pp${i.lp > 0 ? ' up' : ''}">${i.lp > 0 ? `+${fmt(i.lp, 1)}` : '-'}</span></li>`;
  }).join('') : '<li class="none">NOTHING SCORED YET THIS WEEK.</li>'}</ul></div>`;

  // The way back to the dashboard (the site root), under the company's product name and logo (src/data/branding.js).
  const nav = (demo, brand = {}) => `<nav class="box h-nav" aria-label="Sections"><a class="brand" href="/" title="Back to the ${esc(brand.productName ?? 'Ranked')} dashboard"${brand.accentColor ? ` style="--brand:${esc(brand.accentColor)}"` : ''}>${brand.logoUrl ? `<img class="logo" src="${esc(brand.logoUrl)}" alt="" width="16" height="16">` : '<i class="mark" aria-hidden="true"></i>'}<b>${esc(brand.productName ?? 'Ranked')}</b></a>${demo ? '<span class="demo">DEMO DATA</span>' : ''}<button type="button" class="h-info" data-act="rules" title="Rule book: how points, LP, ranks, raids and rewards work" aria-label="Open the rule book">${uiIcon('rules')}</button></nav>`;

  // How much of the viewport the panels cover, in CSS px. The left column only counts while a selection panel is open (the
  // boss plate alone is a corner badge). Measured on the containers, not the animated panel, so it is stable.
  function insets() {
    const vw = innerWidth, vh = innerHeight, r = (sel) => $(sel, root)?.getBoundingClientRect();
    const cards = r('.h-players'), side = r('.h-side'), left = r('.h-left');
    // Without a selection the left column is only the corner badges (the nav and the boss plate): not a band along the whole edge, but the stage must still keep
    // clear of that corner, which is what `corner` says (px from the top-left of the canvas).
    const badges = [...root.querySelectorAll('.h-left > .box')].filter((b) => b.getClientRects().length && !b.closest('[hidden]')).map((b) => b.getBoundingClientRect());
    const corner = !selected && badges.length ? { w: Math.round(Math.max(...badges.map((b) => b.right))), h: Math.round(Math.max(...badges.map((b) => b.bottom))) } : { w: 0, h: 0 };
    return {
      corner,
      left: selected && left ? Math.round(left.right) : 0,
      right: side ? Math.round(vw - side.left) : 0,
      top: 0, // nothing sits along the top edge any more: the nav is in the left column, above the boss plate
      bottom: cards ? Math.round(vh - cards.top) : 0,
    };
  }
  function layout() {
    if (!S) return;
    updateRoster();
    fitRows();
    const i = insets(), key = JSON.stringify(i);
    if (key !== lastInsets) { lastInsets = key; onLayout?.(i); }
  }
  // The scored list shows whole rows only (and scrolls a row at a time), so its last row is never cut off.
  function fitRows() {
    $$('.c-moves ul', root).forEach((ul) => {
      ul.style.height = ''; ul.style.flex = '';
      const li = ul.querySelector('li:not(.none)');
      if (!li) return;
      const rowH = li.getBoundingClientRect().height, avail = ul.getBoundingClientRect().height;
      if (rowH > 4 && avail > rowH) { ul.style.flex = 'none'; ul.style.height = `${Math.floor(avail / rowH) * rowH}px`; }
    });
  }

  function render(s, c = {}) {
    // Dispose subscriptions before replacing the selected panel, but leave a live wardrobe draft alone.
    closePanel?.({ preserveWardrobe: true }); closePanel = null;
    const focus = rosterFocus(), initial = !S;
    ctx = { ...ctx, ...c };
    // The season chart and the leader's gap list show the top of the standings plus the viewer (charts.js seasonChart).
    s = { ...s, chart: seasonChart(s.chart, ctx.me) };
    S = s;
    root.innerHTML = `<div class="hud" data-sel="">
      <div class="h-left">${nav(ctx.demo, ctx.branding)}${bossPlate(s)}<div class="h-sel" hidden></div></div>
      <div class="h-players"><nav class="h-roster-nav" aria-label="Standings pages" hidden>
        <button type="button" class="h-all" data-act="all" title="Every player, in standings order"><b>ALL PLAYERS</b><output aria-live="polite"></output></button>
        <button type="button" data-step="-1" aria-label="Previous players">◀</button>
        <button type="button" data-step="1" aria-label="Next players">▶</button>
      </nav><div class="h-roster-cards"></div></div>
      <div class="h-msg" hidden><div class="box"><p></p></div></div>
      <aside class="h-side">${leader(s)}<div class="box c-chart"><div class="mh"><span>LP</span>${keyHTML(s.chart)}<span>DAY ${s.chart.closed}/${s.chart.total}</span></div>${chartHTML()}</div>${moves(s)}</aside>
    </div>`;
    const hud = $('.hud', root);
    updateRoster({ force: true, focus, reveal: initial ? (selected?.id ?? ctx.me) : undefined });
    const pick = (el) => onSelect({ kind: el.dataset.kind, id: el.dataset.id });
    hud.addEventListener('click', (e) => {
      if (e.target.closest('[data-act="all"]')) { import('./roster-page.js').then(({ openRosterPage }) => openRosterPage(root, { s: S, me: ctx.me, selected: selected?.kind === 'player' ? selected.id : null, onPick: (id) => onSelect({ kind: 'player', id }) })); return; }
      const button = e.target.closest('[data-step]');
      if (button) { updateRoster({ step: Number(button.dataset.step) }); return; }
      const el = e.target.closest('.h-card, .h-boss');
      if (el && !e.target.closest('.h-work')) pick(el);
    });
    hud.addEventListener('keydown', (e) => {
      if (e.target.matches('.h-card') && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault(); pick(e.target);
      }
    });
    $('.h-info', root)?.addEventListener('click', () => import('./rules/index.js').then((m) => m.openRules()));
    $$('.count', root).forEach(countUp);
    mountCharts($('.h-side', root) ?? root, s);
    requestAnimationFrame(() => hud.classList.add('ready'));
    ro?.disconnect();
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => layout()); $$('.h-nav, .h-players, .h-side, .h-left', root).forEach((el) => ro.observe(el)); }
    layout();
    if (selected) select(selected, false);
  }

  // Redraw the pixel charts and re-measure (window resized, fonts loaded, light/dark switched).
  const redraw = () => { if (S) { layout(); mountCharts(root, S); } };

  function select(target, reveal = true) {
    closePanel?.(); closePanel = null;
    selected = target?.kind && S ? target : null;
    if (reveal && selected?.kind === 'player') updateRoster({ reveal: selected.id });
    $$('.h-card, .h-boss', root).forEach((el) => el.classList.toggle('on', Boolean(selected) && el.dataset.kind === selected.kind && el.dataset.id === selected.id));
    const host = $('.h-sel', root);
    if (!host) return;
    host.hidden = !selected;
    if (!selected) { layout(); return; }
    const onClose = () => onSelect({ kind: null, id: null });
    if (selected.kind === 'player') {
      const player = S.players.find((p) => p.id === selected.id);
      if (player) closePanel = openPlayerPanel(host, { player, s: S, game: ctx.game, me: ctx.me, onClose });
    } else if (selected.kind === 'boss' && S.boss) closePanel = openBossPanel(host, { boss: S.boss, s: S, onClose });
    if (!closePanel) { host.hidden = true; selected = null; }
    layout();
    requestAnimationFrame(redraw); // the stage changed width on some layouts; charts measure themselves
  }

  function hover(target) {
    $$('.h-card, .h-boss', root).forEach((el) => el.classList.toggle('hover', Boolean(target) && el.dataset.kind === target.kind && el.dataset.id === target.id));
  }

  // A line in the message box (celebrations). Resolves when it has been read.
  async function message(text, { hold = 2600 } = {}) {
    const box = $('.h-msg', root); if (!box) return;
    const token = ++msgToken, p = $('p', box);
    box.hidden = false;
    if (reduced()) p.textContent = text;
    else { p.textContent = ''; for (const ch of text) { if (token !== msgToken) return; p.textContent += ch; await wait(24); } }
    await wait(hold);
    if (token === msgToken) box.hidden = true;
  }

  return { render, redraw, select, hover, message, insets, get selected() { return selected; } };
}
