export function playerRoute(hash, players) {
  const m = /^#(home|work)\/([a-z][a-z0-9_-]{0,31})(?:\/([a-z]+))?$/i.exec(hash);
  const id = m?.[2].toLowerCase();
  return m && players.some((p) => p.id === id) ? { kind: m[1].toLowerCase(), id, tab: m[3]?.toLowerCase() ?? null } : null;
}
