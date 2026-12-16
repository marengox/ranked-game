// Private, per-World journal. Each operation resolves to { cells, records };
// a discovery is permanent, an activity supplies detail ({} for count only).
// Give a retried activity the same detail.eventId to count it exactly once.
import { newKey, STORAGE_PREFIX } from '../game/inventory.js';

export const JOURNAL_CELL_SIZE = 16;
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const integer = (n, min) => Number.isInteger(n) && n >= min && n <= 2_147_483_647;
const validId = id => typeof id === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(id) && id !== 'constructor';
const validCell = key => {
  if (typeof key !== 'string' || !/^-?\d{1,3},-?\d{1,3}$/.test(key)) return false;
  const [x, z] = key.split(',').map(Number);
  return key === `${x},${z}` && x >= -256 && x < 256 && z >= -256 && z < 256;
};

function check({ cells, records }) {
  if (!Array.isArray(cells) || !cells.every(validCell) || !object(records) ||
      !Object.entries(records).every(([id, r]) => validId(id) && object(r) && integer(r.count, 1) &&
        (r.bestMs === undefined || integer(r.bestMs, 1)) && (r.best === undefined || integer(r.best, 0)))) {
    throw new Error('Invalid journal data.');
  }
}

// Read again before changing a fixture, including when returning from a Home
// with a new scene. Never write this device's journal to a live account.
function local(storage, key, change) {
  const saved = storage.getItem(key);
  const book = saved === null ? { cells: [], records: {}, receipts: {} } : JSON.parse(saved);
  check(book);
  const { receipts, records } = book;
  if (change?.cells) {
    // No ordering by visit, timestamps or poses.
    book.cells = [...new Set([...book.cells, ...change.cells])].sort();
  } else if (change) {
    const { id, detail } = change;
    const row = records[id], events = receipts[id];
    if (row && Boolean(detail) !== Boolean(events)) throw new Error('Invalid journal entry.');
    if (row && (!detail || events.includes(detail.eventId))) return { cells: book.cells, records };
    if ((!row && Object.keys(records).length >= 512) ||
        (detail && Object.values(receipts).reduce((n, ids) => n + ids.length, 0) >= 65536)) {
      throw new Error('This journal is full.');
    }
    const record = records[id] ??= { count: 0 };
    record.count++;
    if (detail) {
      (receipts[id] ??= []).push(detail.eventId);
      if (detail.ms !== undefined) record.bestMs = Math.min(record.bestMs ?? Infinity, detail.ms);
      if (detail.score !== undefined) record.best = Math.max(record.best ?? 0, detail.score);
    }
  }
  if (change) storage.setItem(key, JSON.stringify(book));
  return { cells: book.cells, records };
}

function remote({ player, seed, fetch, timeoutMs }) {
  const url = 'api/journal?' + new URLSearchParams({ player, seed });
  let explored, records;

  function invalidate() {
    explored = records = undefined;
  }

  async function request(change) {
    if (!change) invalidate();
    const response = await fetch(url, {
      method: change ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.timeout(timeoutMs),
      ...(change && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change), keepalive: true }),
    });
    if (!response.ok) {
      if (response.status < 500) invalidate();
      throw Object.assign(new Error('Journal unavailable.'), { status: response.status });
    }
    const data = await response.json();
    if (data?.player !== player || data.seed !== seed) {
      invalidate();
      throw new Error('The journal owner or World changed.');
    }
    check(data);
    if (!change) {
      explored = new Set(data.cells);
      records = data.records;
    } else {
      const accepted = new Set(data.cells);
      if (change.cells?.some(cell => !accepted.has(cell)) || (change.id && !data.records[change.id])) {
        throw new Error('The journal entry was not acknowledged.');
      }
      for (const key of accepted) explored.add(key);
      Object.assign(records, data.records);
    }
  }

  return async change => {
    if (!change || !explored) await request();
    if (change?.cells) {
      const fresh = change.cells.filter(cell => !explored.has(cell));
      for (let i = 0; i < fresh.length; i += 256) await request({ cells: fresh.slice(i, i + 256) });
    } else if (change) await request(change);
    return { cells: [...explored], records: structuredClone(records) };
  };
}

export function createJournalStore({ data, live, seed, fetch = globalThis.fetch, storage, timeoutMs = 5000 }) {
  const { me: player, source, demo } = data;
  const preview = source === 'fixture' || demo;
  const key = STORAGE_PREFIX + 'journal:' + JSON.stringify([source, seed, player]);
  const sync = preview ? change => local(storage ?? globalThis.localStorage, key, change)
    : remote({ player, seed, fetch, timeoutMs });

  // One writer per store. A rejected operation reaches its caller but never
  // prevents a later visit from reloading or a failed change from being retried.
  let tail = Promise.resolve(), pending;
  function enqueue(work) {
    const result = tail.then(() => {
      if (!player || player !== data.me || !seed || (!preview && !live)) throw new Error('Journal unavailable for this player.');
      return work();
    });
    tail = result.catch(() => {});
    return result;
  }

  async function reveal(cells) {
    if (!Array.isArray(cells) || !cells.every(validCell)) throw new Error('Invalid journal cells.');
    // Combine discoveries from adjacent frames and while a request is in
    // flight. No polling, and no location samples are retained or transmitted.
    if (!pending) {
      const batch = pending = { cells: new Set() };
      batch.done = enqueue(async () => {
        if (!preview) await new Promise(resolve => setTimeout(resolve, 350));
        pending = null;
        return sync({ cells: [...batch.cells].sort() });
      });
    }
    for (const cell of cells) pending.cells.add(cell);
    return pending.done;
  }

  async function record(id, detail) {
    if (!validId(id)) throw new Error('Invalid journal entry.');
    if (detail !== undefined) {
      if (!object(detail) || Object.keys(detail).some(k => !['eventId', 'ms', 'score'].includes(k)) ||
          ('eventId' in detail && (typeof detail.eventId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(detail.eventId))) ||
          ('ms' in detail && !integer(detail.ms, 1)) || ('score' in detail && !integer(detail.score, 0))) {
        throw new Error('Invalid journal activity.');
      }
      detail = { ...detail, eventId: detail.eventId ?? newKey() };
    }
    return enqueue(() => sync({ id, detail }));
  }

  return { get: () => enqueue(() => sync()), reveal, record };
}
