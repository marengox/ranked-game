// Builds what the scene is fed (docs/ranked-game.md "Scene API") from derive() and the game's loadouts and appearances.
// Pure: no DOM, runs in node.

import { stageRoster } from './stage-roster.js';

// sky: the Sky (src/game/sky.js); colorScheme stays for callers without one (it is the sky's scheme when there is a sky).
// locations: where each player is ({ lat, lon } rounded, or null): it places the heroes on the ring round the boss (src/env/combat.js ringLayout);
// default: the game's (game.locations).
export function sceneState(s, game, { colorScheme, sky = null, me = null, selected = null, locations = game?.locations } = {}) {
  const heroes = stageRoster(s.ordered, { me, selected });
  return {
    theme: s.theme, colorScheme: sky?.scheme === 'light' || sky?.scheme === 'dark' ? sky.scheme : colorScheme, ...(sky ? { sky } : null), me,
    players: heroes.map((p) => ({
      id: p.id, name: p.name, place: p.rankPlace, rank: p.rank, rankName: p.rankName, rankLp: p.rating, // rank: 0 Wood .. 7 Challenger
      loadout: { ...(game?.loadouts?.[p.id] ?? {}) },
      // the player's saved look (game.appearances, from the server); without one the scene draws the player's default
      ...(game?.appearances?.[p.id] ? { appearance: { ...game.appearances[p.id] } } : null),
    })),
    // remaining: the voxel state (3 full .. 0 defeated) from HP (src/game/raid.js heartsLeft), shown as 3 hearts; idle: no goals, no fight.
    boss: s.boss ? { id: s.boss.boss.id, name: s.boss.boss.name, hp: s.boss.idle ? 1 : s.boss.hp, remaining: s.boss.remaining, total: 3, beaten: s.boss.beaten, idle: Boolean(s.boss.idle) } : null,
    locations: Object.fromEntries(heroes.map((p) => [p.id, locations?.[p.id] ? { lat: locations[p.id].lat, lon: locations[p.id].lon } : null])),
    selected,
  };
}

// The celebration queue (s.events) as scene effects plus the line the message box shows for each.
// An MVP has no 3D effect, only a line. Event keys let the shell remember what the player already saw.
export function celebrations(s) {
  const out = [];
  for (const e of s.events) {
    if (e.kind === 'boss') out.push({ key: e.key, effect: { type: 'beaten' }, text: `${e.boss.boss.name.toUpperCase()} was laid to rest! Every goal this month fell.` });
    else if (e.kind === 'hit') out.push({ key: e.key, effect: { type: 'hit', ...(s.mvp ? { player: s.mvp.id } : {}) }, text: `${e.boss.boss.name.toUpperCase()} took a hit: ${e.boss.done} of ${e.boss.total} goals beaten, ${Math.round(e.boss.progress * 100)}% progress.` });
    else if (e.kind === 'promo') out.push({ key: e.key, effect: { type: 'promotion', player: e.player.id }, text: `${e.player.name} reached ${e.player.rankName}!` });
    else if (e.kind === 'mvp') out.push({ key: e.key, effect: null, text: e.player.weekGain == null ? `${e.player.name} leads the week.` : `${e.player.name} leads the week: +${Math.round(e.player.weekGain * 10) / 10} LP from tasks.` });
  }
  return out;
}
