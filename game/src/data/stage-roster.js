// A bounded spotlight on the standings: reserve room for the viewer and the inspected player, then fill from the top.
// Returns the chosen players in standings order. The diorama seats eight voxel rigs; the HUD uses the same rule for the
// season chart's lines and the leader's gap list, so a large team never crowds or clips them.
const HERO_LIMIT = 8;
export function spotlight(ordered, { me, selected, limit } = {}) {
  if (ordered.length <= limit) return ordered;
  const inspected = selected?.kind === 'player' ? selected.id : null;
  const chosen = new Set(ordered.filter((p) => p.id === me || p.id === inspected).slice(0, limit));
  for (const p of ordered) {
    if (chosen.size >= limit) break;
    chosen.add(p);
  }
  return ordered.filter((p) => chosen.has(p));
}
export const stageRoster = (ordered, opts = {}) => spotlight(ordered, { ...opts, limit: HERO_LIMIT });
