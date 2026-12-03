// Name tags that follow the characters and the boss through the 3D scene (scene.anchor gives the CSS-pixel
// position just above a head). One requestAnimationFrame loop; the tags are plain DOM, outside the HUD panels. A tag that
// would slide under a panel (a focus view can push the boss's tag below the top bar) is hidden instead of half covered.
import { esc, UP } from './dom.js';
import { gemSvg } from './art.js';

// Name tags float above the heads (the party is scattered round the boss, so a plate on the plinth would cover the hero's legs or
// the numeral); ?tags=plate puts them back on the plinth fronts.
const PLATE = new URLSearchParams(location.search).get('tags') === 'plate';
// how far a tag may be nudged (px, right / down) to get out from under a panel: aside first (a tag pushed down lands on its own
// hero's head), then down, then both
const NUDGES = [[36, 0], [-36, 0], [72, 0], [-72, 0], [0, 8], [0, 16], [0, 26], [0, 36], [36, 16], [-36, 16], [72, 24], [-72, 24], [110, 0], [-110, 0]];
// A raid (more than CROWD players) would be a wall of tags: then only the podium, the viewer, and the selected or hovered
// player carry one; the rest of the crowd is named on hover.
const CROWD = 8;
export function createLabels(host, scene, s, { me = null } = {}) {
  const crowd = s.ordered.length > CROWD;
  const items = [
    ...s.ordered.map((p, i) => ({ kind: 'player', id: p.id, always: !crowd || i < 3 || p.id === me, html: `<span class="gem">${gemSvg(p.rank)}</span>${esc(UP(p.name))}`, color: `var(--p-${p.id})`, part: PLATE ? 'plate' : undefined })),
    ...(s.boss ? [{ kind: 'boss', id: s.boss.boss.id, html: esc(UP(s.boss.short)), color: 'var(--ink)', boss: true }] : []),
  ];
  host.innerHTML = items.map((i) => `<div class="h-tag${i.boss ? ' boss' : ''}" data-kind="${i.kind}" data-id="${esc(i.id)}" style="--pc:${i.color}" hidden>${i.html}</div>`).join('');
  const els = [...host.children];
  let raf = 0, selected = null, hovered = null, stopped = false, boxes = [], boxesAt = -1e9;
  const panelRects = (now) => {
    if (now - boxesAt > 300) { boxesAt = now; boxes = [...document.querySelectorAll('.hud .box')].filter((b) => b.getClientRects().length && !b.closest('[hidden]') && !b.parentElement.closest('.box')).map((b) => b.getBoundingClientRect()); }
    return boxes;
  };
  const place = (now) => {
    const w = innerWidth, h = innerHeight;
    els.forEach((el, i) => {
      const it = items[i], is = (t) => Boolean(t) && t.kind === it.kind && t.id === it.id;
      if (it.kind === 'player' && !it.always && !is(selected) && !is(hovered)) { el.hidden = true; return; }
      const a = scene.anchor?.({ kind: items[i].kind, id: items[i].id, part: items[i].part });
      if (!a || a.x < -20 || a.y < -20 || a.x > w + 20 || a.y > h + 20) { el.hidden = true; return; }
      el.hidden = false;
      el.style.transform = `translate(${Math.round(a.x)}px,${Math.round(a.y)}px) translate(-50%,-100%)`;
      const t = el.getBoundingClientRect(), boxes = panelRects(now);
      // A tag that would slide under a panel (a hero standing by a corner badge) is nudged clear, a little down or aside, before it is hidden.
      const clear = (dx, dy) => !boxes.some((r) => t.left + dx < r.right && r.left < t.right + dx && t.top + dy < r.bottom && r.top < t.bottom + dy) && t.left + dx >= 0 && t.right + dx <= w;
      let at = [0, 0];
      if (!clear(0, 0)) at = NUDGES.find(([dx, dy]) => clear(dx, dy)) ?? null;
      if (at && (at[0] || at[1])) el.style.transform = `translate(${Math.round(a.x + at[0])}px,${Math.round(a.y + at[1])}px) translate(-50%,-100%)`;
      el.style.visibility = at ? '' : 'hidden';
      el.classList.toggle('on', Boolean(selected) && selected.kind === items[i].kind && selected.id === items[i].id);
    });
  };
  const tick = (now) => { if (stopped) return; place(now); raf = requestAnimationFrame(tick); };
  raf = requestAnimationFrame(tick);
  return {
    select(t) { selected = t; },
    hover(t) { hovered = t?.kind ? t : null; },
    update() { boxesAt = -1e9; place(performance.now()); }, // place the tags now (the layout check)
    destroy() { stopped = true; cancelAnimationFrame(raf); host.innerHTML = ''; },
  };
}
