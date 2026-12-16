// Data loading: GET api/me and GET api/board (relative URLs, so they hit /play/api/ in production and through the dev
// proxy in vite.config.js). `?demo=1` is passed through, as the classic app does.
// `?fixture=1` skips the network and uses src/data/fixture.json (the app's demo board), and the dev server falls
// back to it by itself when no server is running, and so does a server that has no game API (404).

export class DataError extends Error {
  constructor(message, status = 0) { super(message); this.name = 'DataError'; this.status = status; }
}

const REASONS = { 401: 'Sign in to see the board.', 403: 'Ranked is only open to its players.' };

// Where a signed-out viewer goes: the dashboard's sign-in page, which comes back to the game afterwards.
export const signInUrl = ({ pathname = '/play/', search = '', hash = '' } = {}) => `/login?next=${encodeURIComponent(pathname + search + hash)}`;

export async function getJson(url, fetchFn = (...a) => fetch(...a), { timeoutMs = 12000 } = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  let response;
  try { response = await fetchFn(url, { headers: { Accept: 'application/json' }, cache: 'no-store', signal }); } catch { throw new DataError('The Ranked server is not reachable.'); }
  if (!response.ok) throw new DataError(REASONS[response.status] ?? `The Ranked server answered ${response.status}.`, response.status);
  try { return await response.json(); } catch { throw new DataError(signal.aborted ? 'The Ranked server is not reachable.' : 'The Ranked server sent something that is not data.', response.status); }
}

// Refresh only the board. Unlike initial dev loading, never replace live data with a fixture.
export const loadBoard = ({ fetchFn, demo = false, timeoutMs } = {}) => getJson(`api/board${demo ? '?demo=1' : ''}`, fetchFn, { timeoutMs });

export const loadFixture = async () => (await import('./fixture.json')).default;

// -> { me: playerId | null, board, demo: boolean, source: 'api' | 'fixture' }
export async function loadData({ search = location.search, fetchFn = (...a) => fetch(...a), dev = import.meta.env?.DEV ?? false, fixture = loadFixture } = {}) {
  const query = new URLSearchParams(search);
  const demo = query.get('demo') === '1';
  const preview = demo ? '?demo=1' : '';
  const fromFixture = async (source = 'fixture') => { const f = await fixture(); return { me: f.me.player, board: f.board, demo: true, source }; };
  if (query.get('fixture') === '1') {
    const data = await fromFixture();
    const seed = query.get('world');
    if (!seed) return data;

    // An opt-in regional walk, with enough neighbours to found other
    // villages. Keep the original four players, including the viewer.
    const players = data.board.players.slice();
    const starter = players.at(-1);
    while (players.length < 124) {
      const place = players.length + 1;
      players.push({ ...starter, id: 'resident-' + place, name: 'Resident ' + place, place, events: [] });
    }
    return { ...data, board: { ...data.board, players }, seed };
  }
  try {
    const board = await getJson(`api/board${preview}`, fetchFn);
    // Personal settings never go on the shared board. The game still works without them.
    const account = await getJson(`api/me${preview}`, fetchFn).catch(() => null);
    return { me: account?.player ?? null, googleWarning: account?.googleWarning === true, board, demo: Boolean(board.demo), source: 'api' };
  } catch (error) {
    if (dev && (!error.status || error.status >= 502)) return fromFixture(); // the dev server has no app behind it (the proxy answers 502)
    if (error.status === 404) return fromFixture(); // a server without the game API yet: show the demo company instead of an error
    throw error;
  }
}
