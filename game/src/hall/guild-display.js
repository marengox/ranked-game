// Hydrates Swallow Guild Hall with live standings crests and beaten season/raid trophies. Pure.
import { BOSSES, PLAYERS, THEMES, bossOfMonth, themeOfDate } from '../game/world.js';
import { bossHealth } from '../game/raid.js';
import { trophyById } from '../game/trophies.js';
import { GUILD_TROPHY_SLOTS } from '../game/halls.js';

function playerColor(id) {
  return PLAYERS.find((p) => p.id === id)?.color ?? '#e8b844';
}

function collectBeatenTrophies(board) {
  const seen = new Set();
  const out = [];

  for (const entry of board?.bosses ?? []) {
    const over = entry?.state === 'done';
    const health = bossHealth(entry?.goals ?? [], { over });
    const beaten = entry?.state === 'beaten' || entry?.beaten === true || health.beaten;
    if (!beaten) continue;
    const monthNum = Number(String(entry.month ?? '').slice(5, 7));
    const boss = bossOfMonth(monthNum) ?? BOSSES.find((b) => b.id === entry.boss);
    if (!boss) continue;
    const id = `trophy-${boss.id}`;
    if (seen.has(id) || !trophyById(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: `${boss.name} Trophy`,
      subtitle: entry.month ? `Defeated ${String(entry.month).slice(0, 7)}` : 'Raid Boss Defeated',
      kind: 'boss',
      month: entry.month ?? null,
    });
  }

  for (const season of board?.seasons ?? []) {
    if (!season?.winner && !season?.closed) continue;
    const themeId = THEMES[season.theme] ? season.theme : (season.start ? themeOfDate(season.start) : null);
    if (!themeId) continue;
    const id = `trophy-season-${themeId}`;
    if (seen.has(id) || !trophyById(id)) continue;
    seen.add(id);
    const theme = THEMES[themeId];
    out.push({
      id,
      name: `${theme.name} Champion`,
      subtitle: season.winnerName ? `Won by ${season.winnerName}` : (season.name ?? 'Season Champion'),
      kind: 'season',
      month: season.start ?? null,
    });
  }

  return out;
}

export function hydrateGuildHall(baseLayout, data) {
  const layout = structuredClone(baseLayout);
  const board = data?.board ?? null;
  const rulesRanks = board?.rules?.ranks ?? [];

  const sortedPlayers = [...(board?.players ?? [])]
    .filter((p) => p && p.id)
    .sort((a, b) => (Number(b.rating ?? 0) - Number(a.rating ?? 0)) || (Number(b.rank ?? 0) - Number(a.rank ?? 0)));

  const topPlayers = sortedPlayers.slice(0, 5).map((p, index) => ({
    id: p.id,
    name: p.name ?? p.id,
    position: index + 1,
    rating: Number.isFinite(p.rating) ? Math.round(p.rating) : 0,
    rank: p.rank ?? 0,
    rankName: p.rankName ?? rulesRanks[p.rank] ?? 'Challenger',
    color: p.color ?? playerColor(p.id),
  }));

  const beatenTrophies = collectBeatenTrophies(board);
  const placedTrophies = beatenTrophies.slice(0, GUILD_TROPHY_SLOTS.length);

  // Place live raid/season trophies onto reserved north dais slots
  placedTrophies.forEach((trophy, index) => {
    const slot = GUILD_TROPHY_SLOTS[index];
    layout.objects.push({
      uid: `guild-trophy-${index}`,
      kind: 'trophy',
      ref: trophy.id,
      space: 'ground',
      at: [slot[0], slot[1]],
      rot: 0,
      data: {
        guildTrophy: true,
        title: trophy.name,
        subtitle: trophy.subtitle,
      },
    });
  });

  // Bind top 5 ranked players to the 5 ceremonial crest banners on the north wall
  const slotEmblems = ['crown', 'star', 'tower', 'swallow', 'swallow'];
  for (const obj of layout.objects) {
    const slot = obj.data?.bannerSlot;
    if (!Number.isInteger(slot)) continue;
    const champ = topPlayers[slot] ?? null;
    const emblem = slotEmblems[slot] ?? 'swallow';
    if (champ) {
      obj.data = {
        ...obj.data,
        tint: champ.color,
        trim: '#ffb739',
        emblem,
        playerId: champ.id,
        playerName: champ.name,
        position: champ.position,
        rating: champ.rating,
        rankName: champ.rankName,
        color: champ.color,
      };
    } else {
      obj.data = { ...obj.data, emblem };
    }
  }

  const openWeek = board?.openWeek ?? board?.openDay ?? null;
  const theme = openWeek ? THEMES[themeOfDate(openWeek)] : null;
  const seasonName = board?.season?.name ?? theme?.name ?? 'Current Season';

  return {
    layout,
    honors: {
      seasonName,
      topPlayers,
      trophies: beatenTrophies,
    },
  };
}
