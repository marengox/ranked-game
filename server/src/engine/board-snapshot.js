// One latest board per engine. The projections share a career and label read; the wire
// representation is produced once, not stringified/compressed in each request handler.
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { dayOf } from './weeks.js';
import { readBoardView } from './view.js';

const compress = promisify(gzip);
export function createBoardSnapshot(store, { now = () => new Date(), configVersion = () => 0 } = {}) {
  let latest;
  return async function snapshot(at = now()) {
    const { rows: [head] } = await store.query(`SELECT board_version::text,
      (SELECT value FROM sync_state WHERE key='last_sync') AS sync FROM processing_head WHERE id=1`);
    // LP drifts with the clock; never serve across a close, even within the same minute.
    const key = JSON.stringify([head.board_version, head.sync, configVersion(), dayOf(at), Math.floor(+new Date(at) / 60_000)]);
    if (latest?.key === key) return latest.result;
    const result = (async () => {
      const view = await readBoardView(store, at);
      const json = Buffer.from(JSON.stringify(view.board));
      return { ...view, json, gzip: await compress(json) };
    })();
    latest = { key, result };
    try { return await result; } catch (error) {
      if (latest?.result === result) latest = null;
      throw error;
    }
  };
}
