// Both adapters return { owner, slot, available: number[], district }.
// Every slot, including vacancies, indexes the same planSettlements lots.
import { DataError, getJson } from '../data/index.js';
import { STORAGE_PREFIX, readJson } from '../game/inventory.js';

function localStorageOfDevice() {
  try { return globalThis.localStorage; } catch { return null; }
}

const readOnly = async () => { throw new DataError('Plots are read-only.', 403); };

export function createPlots({ data, live, fetch = globalThis.fetch, storage }) {
  if (data.source === 'fixture') return fixturePlots(data, storage);
  if (!live || !data.me || data.demo || data.source !== 'api') {
    return { canChoose: false, read: readOnly, select: readOnly };
  }

  // No local fallback on a failed live read or an ambiguous write.
  return {
    canChoose: true,
    read: () => getJson('api/plots', fetch),
    select: ({ from, slot }) => getJson('api/plots', (url, init) => fetch(url, {
      ...init, method: 'POST', headers: { ...init.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, slot }),
    })),
  };
}

// Only an explicit local fixture has its own address book. Keep reservations
// for missing players, as on the server, but don't put them in the district.
function fixturePlots({ board, seed = 'demo', me }, storage = localStorageOfDevice()) {
  const key = STORAGE_PREFIX + 'fixture:plots:' + seed;
  const active = new Set(board.players.map(p => p.id));
  const canChoose = !!storage && active.has(me);
  const ahead = 64; // same automatic frontier as server/src/game/addresses.js

  function save({ addresses, next }) {
    storage.setItem(key, JSON.stringify({ addresses: [...addresses], next }));
  }

  function reservations() {
    const saved = readJson(storage, key);
    const addresses = new Map(saved?.addresses);
    const reserved = new Set(addresses.values());
    let next = saved?.next ?? 0;
    const previous = addresses.size;
    for (const id of active) {
      if (addresses.has(id)) continue;
      while (reserved.has(next)) next++;
      addresses.set(id, next++);
    }
    // Reordering even before the first move must not change these Gates.
    // If storage fills up, visits still work but an explicit move must fail.
    if (canChoose && previous !== addresses.size) {
      try { save({ addresses, next }); } catch { /* read-only visit */ }
    }
    return { addresses, next };
  }

  function district({ addresses, next }) {
    return {
      seed, surveySize: next + ahead,
      addresses: Array.from(active, id => ({ id, slot: addresses.get(id) })).sort((a, b) => a.slot - b.slot),
    };
  }

  function snapshot(book) {
    const reserved = new Set(book.addresses.values());
    const available = [];
    for (let i = 0; i < book.next + ahead; i++) if (!reserved.has(i)) available.push(i);
    return { owner: me, slot: book.addresses.get(me), available, district: district(book) };
  }

  function move({ from, slot }) {
    const book = reservations();
    const current = snapshot(book);
    if (![from, slot].every(n => Number.isInteger(n) && n >= 0 && n < book.next + ahead) || from === slot) {
      throw new DataError('Choose a different surveyed plot.', 400);
    }
    if (from !== current.slot || !current.available.includes(slot)) {
      throw new DataError('Plots have changed. Choose again.', 409);
    }
    book.addresses.set(me, slot);
    save(book);
    return snapshot(book);
  }

  async function select(choice) {
    // Re-read inside the lock so two tabs cannot both commit a stale choice.
    const locks = globalThis.navigator?.locks;
    return locks ? locks.request(key, async () => move(choice)) : move(choice);
  }

  return {
    canChoose,
    fixtureDistrict: () => district(reservations()),
    read: canChoose ? async () => snapshot(reservations()) : readOnly,
    select: canChoose ? select : readOnly,
  };
}
