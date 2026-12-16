// The home's own HUD: whose home it is, Back, Work and Rules (pixel icon buttons, src/assets/icons/ui.js). The controls are explained in the rule book (src/hud/rules/). There is no dark / light toggle: the
// colour scheme follows the sky (docs/ranked-game.md "Sky"). Themed by the game's HUD variables
// (hud.css and the season themes: panels, frames, fonts). Edit and Guestbook buttons, the catalog and the panels belong to
// home-edit's UI, which draws into the overlay this file creates (.hw-ui). OWNER: home-world worker.
//
//   const hud = createHomeHud({ root, owner, ownerName, me, onBack })
//   hud.ui          the overlay element for home-edit's UI (pointer-events: none; children opt in with pointer-events: auto)
//   hud.setVisiting(bool)   hud.toast(text)   hud.dispose()
//   hud.setTag(null | { title, sub?, x, y })   the small label next to the pointer over what a click would use (seat, lectern, stand, trophy)
import './home.css';
import './hud.css';
import '../hud/tools/buttons.css';
import { uiIcon } from '../assets/icons/ui.js';
import { esc, UP } from '../hud/dom.js';
import { portraitHtml, refreshPortraits } from '../hud/art.js';

export function createHomeHud({ root, owner, ownerName, me, onBack }) {
  const mine = me === owner;
  const bar = document.createElement('div');
  bar.className = 'hw-hud';
  bar.innerHTML = `
    <nav class="box hw-bar" aria-label="Home">
      <button type="button" class="ib bar hw-back" data-back title="Back" aria-label="Back">${uiIcon('back')}<span>BACK</span></button>
      <span class="sep"></span>
      <span class="hw-who" style="--pc:var(--p-${esc(owner)})"><span class="hw-face">${portraitHtml(owner)}</span>
        <span class="hw-name"><b>${esc(UP(ownerName))}'S HOME</b><small data-sub>${mine ? 'Your home' : 'Visiting'}</small></span></span>
      <span class="sep"></span>
      <a class="ib bar hw-work" href="#work/${esc(owner)}" title="${mine ? 'Your work: daily LP, match history, what scored' : esc(ownerName) + '&#39;s work and match history'}" aria-label="${mine ? 'Your work: daily LP, match history, what scored' : esc(ownerName) + '&#39;s work and match history'}">${uiIcon('work')}<span>WORK</span></a>
      <button type="button" class="ib bar hw-rules" data-rules title="The rule book: the home's controls, your gear and rewards" aria-label="Open the rule book">${uiIcon('rules')}<span>RULES</span></button>
    </nav>
    <div class="hw-stair box" data-stair hidden role="status"></div>
    <div class="hw-toast box" data-toast hidden role="status"></div>
    <div class="hw-tag box" data-tag hidden role="tooltip"></div>`;
  const ui = document.createElement('div');
  ui.className = 'hw-ui';
  root.append(bar, ui);
  refreshPortraits(bar);
  bar.querySelector('[data-back]').addEventListener('click', () => onBack?.());
  bar.querySelector('[data-rules]').addEventListener('click', () => import('../hud/rules/index.js').then((m) => m.openRules({ chapter: 'home' })));
  const toastEl = bar.querySelector('[data-toast]'), tagEl = bar.querySelector('[data-tag]');
  const stairEl = bar.querySelector('[data-stair]');
  let toastTimer = 0, lastStair = null;
  return {
    ui, bar,
    setStair(label) {
      if (lastStair === label) return;
      lastStair = label;
      stairEl.hidden = !label;
      stairEl.textContent = label ? 'E · ' + label : '';
    },
    setTag(tag) {
      if (!tag) { if (!tagEl.hidden) tagEl.hidden = true; return; }
      const html = `<b>${esc(tag.title)}</b>${tag.sub ? `<small>${esc(tag.sub)}</small>` : ''}`;
      if (tagEl.dataset.html !== html) { tagEl.innerHTML = html; tagEl.dataset.html = html; }
      tagEl.hidden = false;
      // below and to the right of the pointer; flipped when it would leave the window
      const W = root.clientWidth, H = root.clientHeight, w = tagEl.offsetWidth, h = tagEl.offsetHeight;
      tagEl.style.left = Math.max(6, Math.min(W - w - 6, tag.x + 16)) + 'px';
      tagEl.style.top = Math.max(6, tag.y + 24 + h > H - 6 ? tag.y - h - 14 : tag.y + 24) + 'px';
    },
    setVisiting(v) { bar.querySelector('[data-sub]').textContent = mine ? 'Your home' : v ? 'Visiting' : 'Home'; },
    toast(text, ms = 2600) {
      toastEl.textContent = text; toastEl.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms);
    },
    dispose() { clearTimeout(toastTimer); bar.remove(); ui.remove(); },
  };
}
