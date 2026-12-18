import { hallKindOf } from '../game/halls.js';

export function playerRoute(hash, players) {
  if (/^#village$/i.test(hash)) return { kind: 'village', id: null, tab: null };
  const hall = /^#hall\/([a-z][a-z0-9_-]{0,31})$/i.exec(hash);
  if (hall) {
    const id = hall[1].toLowerCase();
    return hallKindOf(id) ? { kind: 'hall', id, tab: null } : null;
  }
  const m = /^#(home|work|village)\/([a-z][a-z0-9_-]{0,31})(?:\/([a-z]+))?$/i.exec(hash);
  if (!m) return null;
  const kind = m[1].toLowerCase(), id = m[2].toLowerCase(), tab = m[3]?.toLowerCase() ?? null;
  if ((kind === 'village' && tab) || !players.some((p) => p.id === id)) return null;
  return { kind, id, tab };
}
