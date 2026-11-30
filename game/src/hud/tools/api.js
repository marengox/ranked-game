// The tools' client for the Ranked JSON API (the server's game API (server/src/game/)). Relative URLs, like src/data/index.js, so they hit
// /play/api/ in production and the proxy in vite.config.js while developing. Reads carry `?demo=1` in demo mode.
// The tools only read: the server has no player write endpoints left outside the game's own (api/game, api/home).
//   const api = createApi({ demo })
//   reads    board() week(player, week)
// Every method resolves to the parsed body and rejects with an Error whose message is the server's own words and whose
// .status is the HTTP status (0: not reachable).
export class ApiError extends Error {
  constructor(message, status = 0) { super(message); this.name = 'ApiError'; this.status = status; }
}

export function createApi({ demo = false, fetchFn = (...a) => fetch(...a), timeoutMs = 12000 } = {}) {
  const query = demo ? '?demo=1' : '';
  async function request(url, init) {
    const signal = AbortSignal.timeout(timeoutMs);
    let response;
    try { response = await fetchFn(url, { cache: 'no-store', ...init, signal }); } catch { throw new ApiError('The Ranked server is not reachable.'); }
    const body = await response.json().catch(() => ({}));
    if (signal.aborted) throw new ApiError('The Ranked server is not reachable.');
    if (!response.ok) throw new ApiError(body.error || (response.status === 403 ? 'Ranked is only open to its players.' : `The server answered ${response.status}.`), response.status);
    return body;
  }
  const read = (path, extra = '') => request(`api/${path}${query}${extra ? `${query ? '&' : '?'}${extra}` : ''}`, { headers: { Accept: 'application/json' } });
  return {
    demo,
    board: () => read('board'),
    week: (player, week) => read(`players/${encodeURIComponent(player)}/week`, `week=${encodeURIComponent(week)}`),
  };
}
