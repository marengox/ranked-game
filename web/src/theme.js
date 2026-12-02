// The game's look for the dashboards: the same season art (html[data-art], the calendar quarter, as the game's
// src/data/derive.js picks it) and the same colour scheme (html[data-theme], light from dawn to dusk by the local hour,
// as the game's public/boot.js sets it before the sky is known). The palettes, frames and fonts come from the game's own
// stylesheets (imported in main.jsx), so the two never drift apart. ?theme=haunted|glacier|meadow|volcano and
// ?scheme=dark|light preview one.

export const WORLDS = Object.freeze({
  glacier: { name: 'Frozen peak', months: [1, 2, 3] },
  meadow: { name: 'Meadow route', months: [4, 5, 6] },
  volcano: { name: 'Volcanic cavern', months: [7, 8, 9] },
  haunted: { name: 'Haunted tower', months: [10, 11, 12] },
});

export const worldOfDate = (date = new Date()) =>
  Object.keys(WORLDS).find((id) => WORLDS[id].months.includes(date.getMonth() + 1)) ?? 'haunted';

export function schemeOfDate(date = new Date()) {
  const h = date.getHours() + date.getMinutes() / 60;
  return h >= 5.6 && h < 17.6 ? 'light' : 'dark';
}

export function applyTheme(doc = document, now = new Date()) {
  const q = new URLSearchParams(doc.location?.search ?? '');
  const art = WORLDS[q.get('theme')] ? q.get('theme') : worldOfDate(now);
  const scheme = ['dark', 'light'].includes(q.get('scheme')) ? q.get('scheme') : schemeOfDate(now);
  const root = doc.documentElement;
  if (root.dataset.art !== art) root.dataset.art = art;
  if (root.dataset.theme !== scheme) root.dataset.theme = scheme;
  return { art, scheme };
}

// Set before the first render, then follow the clock like the game does (no toggle).
export function startTheme() {
  applyTheme();
  setInterval(() => applyTheme(), 60_000);
}
