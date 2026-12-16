import { createPresence } from './presence.js';

const failure = (code) => Object.assign(new Error(`Could not enter place: ${code}`), { code });

// One per game. An enter supersedes only a pending transition. Keep the previous
// scene mounted until this resolves; its handle becomes inert on success.
export function createTravel({ enabled = true, ...transport } = {}) {
  let connection, active, pending, resume;

  async function enter({ place, initial, onPeers, onStatus, signal }) {
    if (signal?.aborted) throw failure('aborted');
    if (!enabled) return { move() {}, dispose() {} };
    pending?.abort();
    const attempt = new AbortController();
    pending = attempt;
    const abort = () => attempt.abort();
    signal?.addEventListener('abort', abort);
    const next = { place, initial, onPeers, onStatus };
    try {
      if (connection) {
        const result = await connection.transfer(next, attempt.signal);
        if (result !== 'online') throw failure(result);
      } else {
        const opening = createPresence({ ...transport, ...next, resume });
        if (attempt.signal.aborted) opening.dispose();
        else attempt.signal.addEventListener('abort', opening.dispose);
        const result = await opening.ready;
        attempt.signal.removeEventListener('abort', opening.dispose);
        if (attempt.signal.aborted || result === 'disposed') throw failure('aborted');
        if (result !== 'online') throw failure(result);
        connection = opening;
      }
    } finally {
      if (pending === attempt) pending = null;
      signal?.removeEventListener('abort', abort);
    }

    const room = {
      move(pose) {
        if (active === room) connection.move(pose);
      },
      dispose() {
        if (active !== room) return;
        active = null;
        resume = connection.lease; // returning from the leaderboard must not take over another tab
        connection.dispose();
        connection = null;
      },
    };
    active = room;
    return room;
  }

  return { enter };
}
