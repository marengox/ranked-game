// Event cards: the instant "L PR +6.7 LP" after a refresh. One card per newly seen scored event (src/data/lp-events.js eventCards), the
// viewer's own large, a teammate's one smaller line. Only LP is ever shown, never points. A card fades by itself or on a click; a stack
// of them is capped (the rest is a "+N more" line). The host lives outside the HUD (the HUD redraws itself), over the stage, between the
// side panel and the left column.
//   showEventCards(host, { cards, more }, { hold, gap, reduced }) -> Promise (resolves when the last card is gone)
import './event-cards.css';
import { esc, UP, wait } from './dom.js';

export const lpText = (lp) => {
  const x = Number(lp) || 0, a = Math.abs(x);
  if (a < 0.005) return '+0.0';
  const body = a < 0.995 ? a.toFixed(2) : a.toFixed(1);
  return `${x < 0 ? '−' : '+'}${body}`;
};

export function cardHtml(c) {
  const tag = c.mine ? 'ec mine' : 'ec mate';
  return `<button type="button" class="${tag}" style="--pc:var(--p-${esc(c.player)})" aria-label="${esc(c.name)}: ${esc(c.label)} ${esc(c.title)}, ${lpText(c.lp)} LP">
    <span class="ec-who">${esc(UP(c.mine ? 'You' : c.name))}</span><span class="ec-kind">${esc(UP(c.label))}</span>
    <span class="ec-title">${esc(c.title)}</span><b class="ec-lp">${lpText(c.lp)}<small>LP</small></b></button>`;
}

export async function showEventCards(host, { cards = [], more = 0 } = {}, { hold = 5200, gap = 520, reduced = false } = {}) {
  if (!host || !cards.length) return;
  host.setAttribute('role', 'status'); host.setAttribute('aria-live', 'polite');
  const drop = (el) => { if (!el.isConnected) return; el.classList.add('out'); setTimeout(() => el.remove(), reduced ? 0 : 220); };
  for (const [i, c] of cards.entries()) {
    if (i && !reduced) await wait(gap);
    const wrap = document.createElement('div');
    wrap.innerHTML = cardHtml(c);
    const el = wrap.firstElementChild;
    el.addEventListener('click', () => drop(el));
    host.append(el);
    setTimeout(() => drop(el), hold);
  }
  if (more > 0) { const m = document.createElement('p'); m.className = 'ec-more'; m.textContent = `+${more} MORE IN THE MATCH HISTORY`; host.append(m); setTimeout(() => m.remove(), hold); }
  await wait(hold + 260);
}
