// The guestbook panel: entries newest first, a form to sign when you visit (1..LIMITS.guestbookText characters, the limits shown),
// (limits from GUESTBOOK in src/game/home.js: 3 a day per home) and a Remove button on each entry when it is your own home. Opened from the lectern or the Guestbook button. Browser only.
//   createGuestbook({ container, client, owner, me }) -> { open(), close(), toggle(), get isOpen, onChange(fn), dispose() }
// client: { guestbook: [{ by, text, at }], sign(text) -> Promise, removeEntry?(entry) -> Promise, canEdit, on('change', fn) }.
// Remove needs client.removeEntry (game-state-ext); without it the buttons are not shown.
import { GUESTBOOK, normalizeGuestbookText } from '../../game/home.js';
import { PLAYERS } from '../../game/world.js';
import { esc } from '../../hud/dom.js';

const MAX = GUESTBOOK.maxText;
const nameOf = (id) => PLAYERS.find((p) => p.id === id)?.name ?? String(id ?? 'Someone');
const colorOf = (id) => PLAYERS.find((p) => p.id === id)?.color ?? 'var(--accent)';
const when = (at) => { const d = new Date(at); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
// Newest first; entries without a usable time keep their order after the dated ones.
export const newestFirst = (list) => [...(list ?? [])].map((e, i) => [e, i]).sort(([a, i], [b, j]) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0) || j - i).map(([e]) => e);
// The same text rules as the server (normalizeGuestbookText): trimmed, 1..MAX characters.
export const signCheck = (text) => {
  try { return { ok: true, message: '', text: normalizeGuestbookText(String(text ?? '')) }; } catch (err) { return { ok: false, message: err.message }; }
};
const lengthOf = (text) => [...String(text ?? '').trim()].length;

export function createGuestbook({ container, client, owner, me }) {
  const visiting = !!me && me !== owner, mine = !!client.canEdit && me === owner;
  let open = false, busy = false, error = '', draft = '', confirming = null, subs = new Set();
  const root = document.createElement('section');
  root.className = 'hm-panel hm-book';
  root.hidden = true;
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Guestbook');
  container.appendChild(root);

  const entries = () => newestFirst(client.guestbook);
  function render() {
    const list = entries();
    root.innerHTML = `<div class="hm-title"><span>GUESTBOOK</span><button type="button" class="hm-btn" data-close aria-label="Close the guestbook">X</button></div>
      <div class="hm-sub">${esc(nameOf(owner))}'s home · ${list.length} ${list.length === 1 ? 'entry' : 'entries'}</div>
      ${visiting ? `<form novalidate>
        <label class="hm-sub" for="hm-gb-text">Sign the guestbook</label>
        <textarea id="hm-gb-text" placeholder="Nice place!" aria-describedby="hm-gb-meta">${esc(draft)}</textarea>
        <div class="meta" id="hm-gb-meta"><span data-count></span><button type="submit" class="hm-btn primary" data-sign>Sign</button></div>
        <p class="err" role="alert" data-err></p></form>` : ''}
      <ul class="hm-entries hm-scroll" aria-label="Entries, newest first">${list.length ? list.map((e, i) => `<li class="hm-entry" style="--who:${colorOf(e.by)}">
        <header><b>${esc(nameOf(e.by).toUpperCase())}</b><time datetime="${esc(e.at)}">${esc(when(e.at))}</time></header><p>${esc(e.text)}</p>
        ${mine && typeof client.removeEntry === 'function' ? `<button type="button" class="hm-btn danger del" data-del="${i}">${confirming === i ? 'Remove it?' : 'Remove'}</button>` : ''}</li>`).join('')
        : `<li class="hm-empty">${visiting ? 'Nobody has signed yet. Be the first.' : 'Nobody has signed yet. Visitors can leave a note here.'}</li>`}</ul>`;
    meter();
  }
  function meter() {
    const ta = root.querySelector('textarea');
    if (!ta) return;
    const n = lengthOf(ta.value), c = root.querySelector('[data-count]'), chk = signCheck(ta.value);
    c.textContent = `${n} / ${MAX} characters`; c.classList.toggle('over', n > MAX);
    root.querySelector('[data-sign]').disabled = busy || n === 0 || n > MAX;
    root.querySelector('[data-err]').textContent = error || (n > MAX ? chk.message : '');
  }

  root.addEventListener('input', (e) => { if (e.target.matches('textarea')) { draft = e.target.value; error = ''; meter(); } });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); api.close(); return; }
    if (e.target.matches('textarea')) { e.stopPropagation(); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); root.querySelector('form')?.requestSubmit(); } }
  });
  root.addEventListener('keyup', (e) => { if (e.target.matches('textarea')) e.stopPropagation(); });
  root.addEventListener('submit', async (e) => {
    e.preventDefault();
    const chk = signCheck(draft);
    if (!chk.ok) { error = chk.message; meter(); return; }
    busy = true; error = ''; meter();
    try {
      await client.sign(chk.text);
      draft = ''; busy = false; render();
      root.querySelector('.hm-entries')?.scrollTo?.(0, 0);
      root.querySelector('textarea')?.focus();
    } catch (err) {
      busy = false; error = err?.message ? String(err.message) : 'Could not sign the guestbook. Try again.'; meter();
    }
  });
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('close' in b.dataset) { api.close(); return; }
    if (b.dataset.del != null) {
      const i = Number(b.dataset.del);
      if (confirming !== i) { confirming = i; render(); root.querySelector(`[data-del="${i}"]`)?.focus(); return; }
      const entry = entries()[i]; confirming = null;
      try { await client.removeEntry(entry); render(); } catch (err) { error = err?.message ?? 'Could not remove the entry'; render(); const el = root.querySelector('.hm-entries'); if (el) el.insertAdjacentHTML('beforebegin', `<p class="err" role="alert">${esc(error)}</p>`); error = ''; }
    }
  });
  root.addEventListener('focusout', (e) => { if (confirming != null && !e.relatedTarget?.matches?.('[data-del]')) { confirming = null; render(); } });
  const off = client.on?.('change', () => { if (open) { const had = root.contains(document.activeElement) && document.activeElement?.matches('textarea'); render(); if (had) { const ta = root.querySelector('textarea'); ta?.focus(); ta?.setSelectionRange(ta.value.length, ta.value.length); } } });

  const api = {
    get isOpen() { return open; },
    open() {
      if (open) return; open = true; root.hidden = false; render(); subs.forEach((f) => f(true));
      (root.querySelector('textarea') ?? root.querySelector('[data-close]'))?.focus({ preventScroll: true });
    },
    close() { if (!open) return; open = false; root.hidden = true; subs.forEach((f) => f(false)); },
    toggle() { open ? api.close() : api.open(); },
    onChange(fn) { subs.add(fn); return () => subs.delete(fn); },
    dispose() { off?.(); root.remove(); subs.clear(); },
  };
  return api;
}
