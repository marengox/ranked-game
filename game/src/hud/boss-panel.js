// The boss panel: opens when the raid boss is selected. The month's themed boss and what it fights: the month's
// goals, each with its progress, value and target and the LP it pays; the boss's HP comes from them (src/game/raid.js).
import { esc, UP, fmt, monthName } from './dom.js';
import { bossIconHtml } from './art.js';

const STATUS = {
  live: (b) => `${b.daysLeft ?? '?'} days left`,
  beaten: () => 'Beaten',
  lost: () => 'Escaped',
  upcoming: (b) => `Arrives ${monthName(b.month).slice(0, 3)} 1`,
  idle: () => 'Resting: no goals this month',
};

// A number as the goals list says it: $50K, 7, 1.5K.
const amount = (metric, v) => {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '?';
  const n = Number(v), money = /revenue|cash|burn|money|spend|cost/i.test(metric ?? '');
  const short = Math.abs(n) >= 1000 ? `${fmt(n / 1000, Math.abs(n) >= 10000 || n % 1000 === 0 ? 0 : 1)}K` : fmt(n, n % 1 ? 1 : 0);
  return `${money ? '$' : ''}${short}`;
};

function goalRow(g, raid) {
  const pct = Math.round(g.progress * 100);
  const figure = g.measured ? `${amount(g.metric, g.value)} / ${g.direction === 'at_most' ? 'at most ' : ''}${amount(g.metric, g.target)}` : 'Not measured: counts when marked hit';
  const state = g.beaten ? 'BEATEN' : g.state === 'escaped' ? 'ESCAPED' : `${pct}%`;
  return `<li class="goal-row${g.beaten ? ' won' : ''}">
    <span class="g-text" title="${esc(g.goal)}">${esc(g.goal)}</span><span class="${g.beaten ? 'tick' : ''}">${esc(state)}</span>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <small>${esc(figure)} · +${raid} LP each${g.hitWeek ? ` · paid week closing ${esc(g.hitWeek)}` : ''}</small></li>`;
}

export function openBossPanel(host, ctx) {
  const { boss: b, s, onClose } = ctx;
  const pct = b.idle ? 100 : Math.round((b.hp ?? 0) * 100);
  const sub = b.idle ? 'NO DASHBOARD GOALS THIS MONTH, SO NO FIGHT.'
    : b.beaten ? 'BEATEN: EVERY GOAL FELL.'
      : b.lost ? `IT ESCAPED: ${b.done} OF ${b.total} GOALS BEATEN.`
        : `${b.done} OF ${b.total} GOALS BEATEN.`;
  host.innerHTML = `<section class="box sel" aria-label="${esc(b.boss.name)}">
    <div class="head"><div class="boss-art">${bossIconHtml(b.boss.id, b.remaining)}</div>
      <div><h2>${esc(UP(b.boss.name))}</h2><p class="sub">${esc(UP(monthName(b.month)))} RAID · ${esc(UP(STATUS[b.status](b)))}</p></div>
      <span class="head-btns"><button type="button" class="close" data-help title="The rule book: raid bosses" aria-label="Open the rule book at raid bosses">?</button><button type="button" class="close" data-close aria-label="Close">X</button></span></div>
    <div class="scroll">
      ${b.idle ? `<p class="goal">${esc(b.boss.name)} waits for this month's goals.</p>` : ''}
      <div class="hp boss-hp" role="img" aria-label="${b.idle ? 'No fight' : `${pct}% health left`}"><span class="trk"><i style="--w:${pct}%;--hpc:${b.idle ? '#8a8a9a' : '#e2484a'}"></i></span><span class="state">${b.beaten ? 'BEATEN' : b.lost ? 'ESCAPED' : b.idle ? 'RESTING' : `${pct}% HP`}</span></div>
      <p class="sub">${esc(sub)}</p>
      ${b.goals.length ? `<ul class="heroes goals">${b.goals.map((g) => goalRow(g, s.raid)).join('')}</ul>` : ''}
    </div></section>`;
  host.querySelector('[data-close]').addEventListener('click', onClose);
  host.querySelector('[data-help]').addEventListener('click', () => import('./rules/index.js').then((m) => m.openRules({ chapter: 'raids' })));
  return () => { host.innerHTML = ''; };
}
