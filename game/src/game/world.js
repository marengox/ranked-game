// Seasons, art themes and the twelve monthly raid bosses (see docs/ranked-game.md).
// One art theme per season (calendar quarter), one boss per calendar month, each drawn in its season's theme.
// Each boss is the face of its calendar month: what it fights is that month's goals (server/src/engine/raids.js on the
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

// The players: the demo company's four (Northwind Labs, the offline fixture and the server's demo) with their colour and
// starting identity, plus whoever else the board lists (syncPlayers). Ids match the backend. PLAYERS is one array that
// is updated in place, so every module that imported it sees the board's players.
const KNOWN = Object.freeze([
  Object.freeze({ id: 'ben', name: 'Ben', color: '#e2622a', identity: 'spiky orange hair, goatee' }),
  Object.freeze({ id: 'cleo', name: 'Cleo', color: '#8664e2', identity: 'dark hair, round glasses' }),
  Object.freeze({ id: 'ada', name: 'Ada', color: '#4aaa66', identity: 'blond hair' }),
  Object.freeze({ id: 'dev', name: 'Dev', color: '#2f8fd8', identity: 'black side-parted hair, short beard' }),
]);
// Colours for any other player, in order of appearance on the board.
export const PLAYER_COLORS = Object.freeze(['#d8a02a', '#d04a7a', '#2aa6a0', '#9a6a3a', '#7a8a2a', '#c04a3a', '#5a6ad8', '#8a8a9a']);
export const PLAYERS = KNOWN.map((p) => ({ ...p }));

// boardPlayers: [{ id, name }] from GET api/board. Known ids keep their colour and take the board's name; new ids are added.
export function syncPlayers(boardPlayers = []) {
  for (const bp of boardPlayers) {
    if (!bp?.id) continue;
    const id = String(bp.id), name = String(bp.name ?? id);
    const known = PLAYERS.find((p) => p.id === id);
    if (known) { known.name = name; continue; }
    const extra = PLAYERS.length - KNOWN.length;
    PLAYERS.push({ id, name, color: PLAYER_COLORS[extra % PLAYER_COLORS.length], identity: '' });
  }
  return PLAYERS;
}
export const isPlayer = (id) => PLAYERS.some((p) => p.id === id);

export const themeOfMonth = (month) => Object.values(THEMES).find((t) => t.months.includes(month)).id;
// iso: 'YYYY-MM-DD' (e.g. board.openWeek or a season's start)
export const themeOfDate = (iso) => themeOfMonth(Number(String(iso).slice(5, 7)));
export const bossOfMonth = (month) => BOSSES.find((b) => b.month === month);
export const bossById = (id) => BOSSES.find((b) => b.id === id) ?? null;
export const themeBosses = (theme) => THEMES[theme].months.map(bossOfMonth);
