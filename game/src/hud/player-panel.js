// The player panel: opens when a character (or a player card) is selected. A compact block: who they are, the stats the
// bottom card does not show, the gear (src/hud/equipment/: slot icons, item count, and the button that opens the wardrobe,
// the dress-up screen) and, above it, a row of icon buttons: Work (the in-game tools, #work/<player>), Home (#home/<player>)
// and Dress up (the wardrobe), drawn in src/assets/icons/ui.js.
import './equipment/equipment.css';
import { esc, UP, fmt } from './dom.js';
import { portraitHtml, gemSvg } from './art.js';
import { mountEquipment } from './equipment/summary.js';
import { uiIcon } from '../assets/icons/ui.js';
import './tools/buttons.css';

// mountEquipment(host, ctx) is called once per opening with an empty host element (<div data-mount="equipment">) inside the
// panel's scrolling area; it returns a cleanup function that runs when the panel closes or switches player.
//   ctx = { player, game, canEdit, s }  (the derived player, loadGame() result, game.canEdit(player.id), the derived state)
export { mountEquipment };

// The icon buttons: links for the two routes, a button for the wardrobe. Tooltip and accessible name on every one.
function toolButtons(p, mine, game) {
  const work = mine ? 'Your work: daily LP, match history, what scored' : `${p.name}'s work and match history`;
  const home = mine ? 'Your home: rooms, trophies, guestbook' : `Visit ${p.name}'s home`;
  const dress = mine ? 'Dress up: change what you wear and how you look' : `${p.name}'s gear`;
  return `<a class="ib" href="#work/${esc(p.id)}" title="${esc(work)}" aria-label="${esc(work)}">${uiIcon('work')}<span>WORK</span></a>
    <a class="ib" href="#home/${esc(p.id)}" title="${esc(home)}" aria-label="${esc(home)}">${uiIcon(mine ? 'home' : 'visit')}<span>${mine ? 'HOME' : 'VISIT'}</span></a>
    ${game ? `<button type="button" class="ib" data-dress title="${esc(dress)}" aria-label="${esc(dress)}">${uiIcon('dress')}<span>${mine ? 'DRESS UP' : 'GEAR'}</span><i class="ib-n" data-dress-new hidden></i></button>` : ''}`;
}

const signedLp = (x) => (x === null || x === undefined ? '-' : Math.abs(x) < 0.05 ? '±0' : `${x > 0 ? '+' : '−'}${fmt(Math.abs(x), 1)}`);
const ordinal = (n) => ['1st', '2nd', '3rd'][n - 1] ?? `${n}th`;

export function openPlayerPanel(host, ctx) {
  const { player: p, s, me, onClose } = ctx;
  const mine = me === p.id;
  // LP, the next rank, today's change and this week are on the player's card at the bottom; here they are in words (signed LP), plus the status.
  const status = p.placing ? '<div><dt>STATUS</dt><dd>Placing</dd></div>' : p.atRisk ? '<div><dt>STATUS</dt><dd class="dn">At risk</dd></div>' : '';
  host.innerHTML = `<section class="box sel" style="--pc:var(--p-${esc(p.id)})" aria-label="${esc(p.name)}">
    <div class="head"><div class="face">${portraitHtml(p.id)}</div>
      <div><h2>${esc(UP(p.name))}${mine ? ' (you)' : ''}</h2><p class="sub"><span class="gem" style="display:inline-block;vertical-align:middle">${gemSvg(p.rank)}</span> ${esc(UP(p.rankName))} · ${ordinal(p.rankPlace)} place</p></div>
      <button type="button" class="close" data-close aria-label="Close">X</button></div>
    <div class="ib-row" role="group" aria-label="${esc(p.name)}: tools">${toolButtons(p, mine, ctx.game)}</div>
    <div class="scroll">
      <dl class="stats">
        <div><dt>TODAY</dt><dd class="${p.lastDay?.change > 0 ? 'up' : p.lastDay?.change < 0 ? 'dn' : ''}">${signedLp(p.lastDay?.change)}</dd></div>
        <div><dt>THIS WEEK</dt><dd class="${p.weekNet > 0 ? 'up' : p.weekNet < 0 ? 'dn' : ''}">${signedLp(p.weekNet)}</dd></div>
        ${status}
      </dl>
      <div data-mount="equipment"></div>
    </div></section>`;
  host.querySelector('[data-close]').addEventListener('click', onClose);
  // Dress up opens the wardrobe through the equipment block's own button (summary.js), so the two stay one thing.
  host.querySelector('[data-dress]')?.addEventListener('click', () => host.querySelector('.eq-open')?.click());
  const badge = host.querySelector('[data-dress-new]');
  const paintBadge = () => { const n = ctx.game?.canEdit(p.id) ? ctx.game.unseen.length : 0; if (badge) { badge.hidden = !n; badge.textContent = n ? String(n) : ''; badge.setAttribute('aria-label', `${n} new items`); } };
  paintBadge();
  const offs = [ctx.game?.on?.('seen', paintBadge), ctx.game?.on?.('change', paintBadge)];
  const cleanup = mountEquipment(host.querySelector('[data-mount="equipment"]'), { player: p, game: ctx.game, canEdit: Boolean(ctx.game?.canEdit(p.id)), s });
  return (options) => { offs.forEach((off) => off?.()); if (typeof cleanup === 'function') cleanup(options); host.innerHTML = ''; };
}
