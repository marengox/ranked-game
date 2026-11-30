// Seasons, art themes and the twelve monthly raid bosses (see docs/ranked-game.md).
// One art theme per season (calendar quarter), one boss per calendar month, each drawn in its season's theme.
// Each boss is the face of its calendar month: what it fights is that month's goals (engine/raids.js on the
// server; HP from progress on them in src/game/raid.js). Its own art and drop never change; the goals do.

export const THEMES = Object.freeze({
  haunted: { id: 'haunted', name: 'Haunted tower', months: [10, 11, 12], quarter: 'Oct–Dec' },
  glacier: { id: 'glacier', name: 'Frozen peak', months: [1, 2, 3], quarter: 'Jan–Mar' },
  meadow: { id: 'meadow', name: 'Meadow route', months: [4, 5, 6], quarter: 'Apr–Jun' },
  volcano: { id: 'volcano', name: 'Volcanic cavern', months: [7, 8, 9], quarter: 'Jul–Sep' },
});

export const BOSSES = Object.freeze([
  { month: 1, id: 'colossus', name: 'The Colossus', theme: 'glacier' },
  { month: 2, id: 'sphinx', name: 'The Sphinx', theme: 'glacier' },
  { month: 3, id: 'hydra', name: 'The Hydra', theme: 'glacier' },
  { month: 4, id: 'kraken', name: 'The Kraken', theme: 'meadow' },
  { month: 5, id: 'void', name: 'The Void', theme: 'meadow' },
  { month: 6, id: 'warden', name: 'The Warden', theme: 'meadow' },
  { month: 7, id: 'crown', name: 'The Crown', theme: 'volcano' },
  { month: 8, id: 'dragon', name: 'The Dragon', theme: 'volcano' },
  { month: 9, id: 'phoenix', name: 'The Phoenix', theme: 'volcano' },
  { month: 10, id: 'lich', name: 'The Lich', theme: 'haunted' },
  { month: 11, id: 'gatekeeper', name: 'The Gatekeeper', theme: 'haunted' },
  { month: 12, id: 'echo', name: 'The Echo', theme: 'haunted' },
]);

export const themeOfMonth = (month) => Object.values(THEMES).find((t) => t.months.includes(month)).id;
// iso: 'YYYY-MM-DD' (e.g. board.openWeek or a season's start)
export const themeOfDate = (iso) => themeOfMonth(Number(String(iso).slice(5, 7)));
export const bossOfMonth = (month) => BOSSES.find((b) => b.month === month);
export const bossById = (id) => BOSSES.find((b) => b.id === id) ?? null;
export const themeBosses = (theme) => THEMES[theme].months.map(bossOfMonth);
