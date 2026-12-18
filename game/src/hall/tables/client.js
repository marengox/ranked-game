// Live tabletop game client for shared halls (#hall/<venueId>).
// Polls GET /play/api/tables?place=hall/<venueId> (~850ms while an overlay is open, ~3s while
// walking around the hall), pauses when hidden/disposed, handles offline/preview mode cleanly,
// and submits actions via POST /play/api/tables/action with same-origin headers.
import { getJson } from '../../data/index.js';

export const POLL_OPEN_MS = 850;
export const POLL_IDLE_MS = 3000;

export class TableActionError extends Error {
  constructor(message, { status = 0, code = 'error' } = {}) {
    super(message);
    this.name = 'TableActionError';
    this.status = status;
    this.code = code;
  }
}

export async function postTableAction(
  body,
  fetchFn = (...a) => fetch(...a),
  { url = 'api/tables/action', timeoutMs = 10000 } = {},
) {
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : undefined;
  let response;
  try {
    response = await fetchFn(url, {
      method: 'POST',
      mode: 'same-origin',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      cache: 'no-store',
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  } catch {
    throw new TableActionError('Unable to reach the table server.', { status: 0, code: 'offline' });
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    throw new TableActionError(
      response.ok ? 'The table server sent an unexpected response.' : `Table server error (${response.status}).`,
      { status: response.status, code: 'bad_response' },
    );
  }

  if (!response.ok || data?.ok === false) {
    throw new TableActionError(
      data?.error || `Table action failed (${response.status}).`,
      { status: response.status, code: data?.code || 'invalid' },
    );
  }
  return data;
}

export async function fetchHallTables(
  place,
  { fetchFn = (...a) => fetch(...a), getJsonFn = getJson, timeoutMs = 10000 } = {},
) {
  const url = `api/tables?place=${encodeURIComponent(place)}`;
  return getJsonFn(url, fetchFn, { timeoutMs });
}

export function createTableClient({
  place,
  live = true,
  preview = false,
  me = null,
  fetchFn = (...a) => fetch(...a),
  getJsonFn = getJson,
  pollOpenMs = POLL_OPEN_MS,
  pollIdleMs = POLL_IDLE_MS,
  doc = globalThis.document,
  now = () => Date.now(),
} = {}) {
  const listeners = new Set();
  const canConnect = Boolean(live && !preview && me);

  let disposed = false;
  let activeTableId = null;
  let pollTimer = null;
  let inFlight = null;
  let consecutiveFailures = 0;

  let state = {
    place,
    status: canConnect ? 'loading' : 'offline',
    offlineReason: canConnect
      ? null
      : (preview
        ? 'Preview mode — tabletop games are read-only here.'
        : 'Offline mode — sign in to a live server to play at hall tables.'),
    tables: [],
    byId: new Map(),
    stats: { wins: 0, handsPlayed: 0, byGame: {} },
    serverNow: null,
    syncedAt: 0,
    lastError: null,
  };

  function emit() {
    for (const fn of listeners) {
      try { fn(state); } catch (err) { console.warn('table-client listener:', err); }
    }
  }

  function clearTimer() {
    if (pollTimer !== null) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  function isHidden() {
    return Boolean(doc && doc.hidden === true);
  }

  function scheduleNext() {
    clearTimer();
    if (disposed || !canConnect || isHidden()) return;
    if (state.status === 'offline') return;
    const base = activeTableId ? pollOpenMs : pollIdleMs;
    const delay = consecutiveFailures > 0
      ? Math.min(10000, base * Math.min(4, consecutiveFailures + 1))
      : base;
    pollTimer = setTimeout(() => {
      pollTimer = null;
      refresh().finally(scheduleNext);
    }, delay);
  }

  function applyTableList(payload) {
    const list = Array.isArray(payload?.tables) ? payload.tables : [];
    const byId = new Map(list.map((t) => [t.id, t]));
    state = {
      ...state,
      status: 'live',
      offlineReason: null,
      tables: list,
      byId,
      stats: payload?.stats ?? state.stats,
      serverNow: Number.isFinite(payload?.now) ? payload.now : now(),
      syncedAt: now(),
      lastError: null,
    };
    consecutiveFailures = 0;
    emit();
  }

  function applySingleTable(payload) {
    const tbl = payload?.table;
    if (!tbl?.id) return;
    const byId = new Map(state.byId);
    byId.set(tbl.id, tbl);
    const tables = state.tables.some((t) => t.id === tbl.id)
      ? state.tables.map((t) => (t.id === tbl.id ? tbl : t))
      : [...state.tables, tbl];
    state = {
      ...state,
      status: 'live',
      offlineReason: null,
      tables,
      byId,
      serverNow: Number.isFinite(payload?.now) ? payload.now : now(),
      syncedAt: now(),
      lastError: null,
    };
    consecutiveFailures = 0;
    emit();
  }

  async function refresh() {
    if (disposed || !canConnect) return state;
    if (inFlight) return inFlight;
    const req = (async () => {
      try {
        const payload = await fetchHallTables(place, { fetchFn, getJsonFn });
        if (disposed) return state;
        applyTableList(payload);
      } catch (err) {
        if (disposed) return state;
        const status = err?.status ?? 0;
        consecutiveFailures += 1;
        if (status === 401 || status === 403) {
          state = {
            ...state,
            status: 'offline',
            offlineReason: status === 403
              ? 'Tabletop games are unavailable in demo or guest mode.'
              : 'Sign in to join live tabletop games.',
            lastError: err?.message || 'Unauthorized',
          };
          clearTimer();
          emit();
        } else if (status === 404) {
          state = {
            ...state,
            status: 'offline',
            offlineReason: 'Tabletop game server is not available for this hall.',
            lastError: err?.message || 'Unavailable',
          };
          clearTimer();
          emit();
        } else {
          state = {
            ...state,
            status: state.tables.length ? 'error' : 'offline',
            offlineReason: state.tables.length ? null : 'Could not reach the tabletop game server (retrying…).',
            lastError: err?.message || 'Connection interrupted',
          };
          emit();
        }
      } finally {
        if (inFlight === req) inFlight = null;
      }
      return state;
    })();
    inFlight = req;
    return req;
  }

  async function act(tableId, action, payload = {}) {
    if (!canConnect || state.status === 'offline') {
      throw new TableActionError(
        state.offlineReason || 'Tabletop actions require a live session.',
        { status: 0, code: 'offline' },
      );
    }
    try {
      const res = await postTableAction({ place, tableId, action, ...payload }, fetchFn);
      if (!disposed) {
        applySingleTable(res);
        // Refresh full list shortly after actions that may complete hands (keeps stats fresh)
        if (action === 'stand' || action === 'fold' || action === 'resign' || action === 'call_liar' || action === 'accept_draw') {
          refresh();
        }
      }
      return res;
    } catch (err) {
      if (!disposed) {
        state = { ...state, lastError: err?.message || 'Action failed' };
        emit();
      }
      throw err;
    }
  }

  function setActiveTable(tableId) {
    const next = tableId || null;
    if (activeTableId === next) return;
    activeTableId = next;
    if (!disposed && canConnect && state.status !== 'offline') {
      if (next && !isHidden()) {
        refresh().finally(scheduleNext);
      } else {
        scheduleNext();
      }
    }
  }

  function remainingTurnMs(table) {
    const base = table?.state?.turnRemainingMs;
    if (base === null || base === undefined || !Number.isFinite(base)) return null;
    const elapsed = Math.max(0, now() - state.syncedAt);
    return Math.max(0, base - elapsed);
  }

  function mySeatedTable() {
    return state.tables.find((t) => t.seated) ?? null;
  }

  function onVisibilityChange() {
    if (disposed || !canConnect) return;
    if (isHidden()) {
      clearTimer();
    } else if (state.status !== 'offline') {
      refresh().finally(scheduleNext);
    }
  }

  if (canConnect) {
    doc?.addEventListener?.('visibilitychange', onVisibilityChange);
    if (!isHidden()) {
      refresh().finally(scheduleNext);
    }
  }

  return {
    place,
    get live() { return canConnect; },
    getSnapshot: () => state,
    getTable: (tableId) => state.byId.get(tableId) ?? null,
    mySeatedTable,
    remainingTurnMs,
    setActiveTable,
    refresh,
    act,
    sit: (tableId, seat = null) => act(tableId, 'sit', seat === null ? {} : { seat }),
    stand: (tableId) => act(tableId, 'stand'),
    addBot: (tableId, seat = null) => act(tableId, 'add_bot', seat === null ? {} : { seat }),
    removeBot: (tableId, opts = {}) => act(tableId, 'remove_bot', opts),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimer();
      doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
      listeners.clear();
    },
  };
}
