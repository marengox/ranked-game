// One private checkpoint per tab and home. Session storage is intentionally not the
// localStorage used by the public offline home, nor shared with another open tab.
import { STORAGE_PREFIX, readJson } from '../../game/inventory.js';
import { recoverHomeDraft, sanitizeHome, validateHome } from '../../game/home.js';
import { mergeHome } from './merge.js';

function tabStorage() {
  try { return globalThis.sessionStorage; } catch { return null; }
}

export function createDrafts(client, { owner, me, preview, storage = tabStorage() }) {
  if (!client.canEdit || !owner || owner !== me || client.owner !== owner || client.me !== me) return null;
  const key = `${STORAGE_PREFIX}draft:${preview ? 'demo' : 'live'}:${client.source}:${owner}`;
  let last = null;

  function clear() {
    last = null;
    try { storage?.removeItem(key); } catch { /* storage blocked */ }
  }

  function write(base, history, review, submission, force = false) {
    const home = history.current;
    // Ignore hover, selection, and other redraws that do not change the document.
    if (!force && last?.home === home && last.base === base && last.review === review && last.submission === submission) return true;
    if (!history.dirty && !submission) {
      if (last) clear();
      return true;
    }
    try {
      storage.setItem(key, JSON.stringify({ base, home, from: review?.from, submitted: submission?.home }));
      last = { base, home, review, submission };
      return true;
    } catch {
      return false; // never promise Keep Draft on a blocked or full device
    }
  }

  function read(latest) {
    const saved = readJson(storage, key);
    if (!saved) return null;
    try {
      const { base } = saved;
      if (!Number.isSafeInteger(base.version) || base.version < 0 || !validateHome(base.home).ok) return null;
      const home = recoverHomeDraft(saved.home);
      let from = saved.from == null ? sanitizeHome(base.home) : recoverHomeDraft(saved.from);
      const submitted = saved.submitted == null ? null : recoverHomeDraft(saved.submitted);
      if (!home || !from || (saved.submitted != null && !submitted)) return null;
      // The server may have accepted a pending save just before reload. If all
      // submitted changes are already present, replay only later work (even Undo).
      if (submitted && latest.version > base.version) {
        const applied = mergeHome(base.home, submitted, latest.home);
        if (!applied.details.length && JSON.stringify(applied.home) === JSON.stringify(latest.home)) from = submitted;
      }
      return { from, home };
    } catch { return null; }
  }

  return { read, write, clear };
}
