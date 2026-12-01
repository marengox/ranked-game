// Budget eight voxel rigs. Reserve room for the viewer and inspected player,
// then fill from the top of the standings. Return heroes in standings order.
const HERO_LIMIT = 8;
export function stageRoster(ordered, { me, selected } = {}) {
  if (ordered.length <= HERO_LIMIT) return ordered;
  const inspected = selected?.kind === 'player' ? selected.id : null;
  const pinned = ordered.filter((p) => p.id === me || p.id === inspected);
  const heroes = new Set(pinned);
  for (const p of ordered) {
    if (heroes.size === HERO_LIMIT) break;
    heroes.add(p);
  }
  return ordered.filter((p) => heroes.has(p));
}
