// The home's own UI: the Guestbook and Edit home buttons, edit mode (src/home/ui/edit-view.js over src/home/edit/), the armor stand
// outfit dialog and the guestbook panel. home-world calls mountHomeUi after the world exists (docs/ranked-game-home.md "Home API").
// OWNER: home-edit.
//
//   mountHomeUi({ container, world, client, game, me, owner, reducedMotion }) -> { openGuestbook(), closeGuestbook(), openStand(uid), openTrophy(uid), startEdit(), stopEdit(), dispose() }
//     openStand / openTrophy: what a click on a stand or a trophy does (the controller walks up first). The owner gets the outfit dialog (saved
//     through client.save) and the trophy card with swap and put away; a visitor gets the outfit and the trophy's story, read-only.
//     container: the overlay element of the home (pointer-events:none; the widgets here take the pointer themselves)
//     world:  { canvas, home, setHome(home), pick(x, y), setGhost(g|null), setEditMode(bool), setSelected(uid|null) }   (src/home/README.md)
//     client: the loadHome() result of src/game/home-client.js: { home, guestbook, canEdit, save(home), sign(text), removeEntry?(entry),
//             on('change', fn), refresh(), earned } (src/game/home-client.js). save() rejects with .code 'conflict' (the client then holds
//             the latest copy; Save again keeps the edit) or 'invalid' with .errors [{ path, message }]; other codes show their message.
//     game:   the loadGame() result: .inventory (entries { item, week, reason }) decides which items a stand may wear and which
//             trophies are earned.
//     me, owner: player ids; the Edit button shows when me === owner and client.canEdit; visitors get the signing form.
// No extensions to the documented contracts. home-world: game.inventory is read as { [playerId]: entries } (an array also works).
import './home-ui.css';
import '../../hud/tools/buttons.css';
import { uiIcon } from '../../assets/icons/ui.js';
import { ownedSet } from '../../hud/equipment/model.js';
import { trophiesOf } from '../../game/trophies.js';
import { createEditor } from '../edit/editor.js';
import { loadoutOf, objectOf } from '../edit/placement.js';
import { describeSaveError } from '../edit/editor.js';
import { earnedLine, trophyCard, swapChoices, withOutfit, withTrophy, withoutTrophy } from '../edit/cards.js';
import { createEditView } from './edit-view.js';
import { createGuestbook } from './guestbook.js';
import { openStandDialog } from './stand-dialog.js';
import { openStandCard } from './stand-card.js';
import { openTrophyCard } from './trophy-card.js';
import { PLAYERS } from '../../game/world.js';

export function mountHomeUi({ container, world, client, game, me = null, owner, reducedMotion = false }) {
  const root = document.createElement('div');
  root.className = 'hm hw-ui-home';
  container.appendChild(root);

  const canEdit = !!client?.canEdit && !!me && me === owner;
  // game.inventory is { [playerId]: entries }; the owner's items decide what a stand may wear, client.earned (or the same
  // inventory) which trophies may stand in the room.
  const entries = () => { const inv = game?.inventory; return Array.isArray(inv) ? inv : inv?.[owner] ?? []; };
  const getContext = () => ({ owned: ownedSet(entries()), trophies: new Set(client?.earned ?? trophiesOf(entries())) });
  const space = (world.home?.spaces?.find((s) => s.kind === 'room') ?? world.home?.spaces?.[0])?.id ?? 'main';

  const book = createGuestbook({ container: root, client, owner, me });
  const editor = createEditor({ world, client, space, getContext, getHome: () => client?.home ?? world.home });

  // ---- the buttons of the home ----
  const home = document.createElement('div');
  home.className = 'hm-panel hm-home';
  home.setAttribute('role', 'toolbar');
  home.setAttribute('aria-label', 'Home');
  root.appendChild(home);
  function drawHome() {
    const n = client?.guestbook?.length ?? 0;
    const visitor = me && me !== owner;
    const book$ = visitor ? 'Read the guestbook and sign it' : 'Read the guestbook';
    home.innerHTML = `<button type="button" class="ib hm-ib" data-act="book" aria-pressed="${book.isOpen}" title="${book$}" aria-label="${book$}${n ? `, ${n} entr${n === 1 ? 'y' : 'ies'}` : ''}">${uiIcon('guestbook')}<span>${visitor ? 'SIGN' : 'GUESTBOOK'}</span>${n ? `<i class="ib-n">${n}</i>` : ''}</button>${canEdit ? `<button type="button" class="ib hm-ib" data-act="edit" title="Edit home: place, move and remove furniture, trophies and armor stands" aria-label="Edit home: place, move and remove furniture, trophies and armor stands">${uiIcon('edit')}<span>EDIT HOME</span></button>` : ''}`;
  }
  home.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.act === 'book') book.toggle();
    else if (b?.dataset.act === 'edit') api.startEdit();
  });
  const offBook = book.onChange(drawHome);
  const offClient = client?.on?.('change', drawHome);

  // ---- toast after saving ----
  const toast = document.createElement('div');
  toast.className = 'hm-panel hm-status ok'; toast.hidden = true; toast.setAttribute('role', 'status');
  root.appendChild(toast);
  let toastTimer = 0;
  const offEditor = editor.on('change', () => {
    const s = editor.state();
    home.hidden = s.active;
    if (!s.active && s.notice === 'Home saved') { toast.textContent = 'Home saved'; toast.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast.hidden = true; }, 2600); }
  });

  // ---- the armor stand dialog ----
  function openStand(uid, opener) {
    const s = editor.state(), o = s.home && objectOf(s.home, uid);
    if (!o || o.kind !== 'stand') return;
    openStandDialog({
      container: root, loadout: loadoutOf(o), owned: getContext().owned, reducedMotion, opener,
      onDone: (loadout) => editor.setLoadout(uid, loadout),
    });
  }
  // ---- stands and trophies used outside edit mode ----
  const ownerName = PLAYERS.find((p) => p.id === owner)?.name ?? owner;
  let modal = null;
  const closeModal = () => { const m = modal; modal = null; m?.close(); };
  const flash = (text) => { toast.textContent = text; toast.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast.hidden = true; }, 2600); };
  // The owner's change as one save of the whole home. A conflict means the client already holds the latest copy: the same change is applied to it once more.
  async function saveHome(change) {
    const attempt = async () => { const next = change(client.home ?? world.home); const res = await client.save(next); world.setHome(res?.home ?? next); };
    try { await attempt(); }
    catch (err) {
      let last = err;
      if (err?.code === 'conflict' || err?.status === 409) { try { await attempt(); return; } catch (again) { last = again; } }
      const d = describeSaveError(last, client.home ?? world.home);
      throw new Error([d.message, ...d.details].join(' '));
    }
  }
  const grantOf = (id) => { const g = earnedLine(entries(), id); return g.owned ? [g.reason, g.when].filter(Boolean).join(', ') : ''; };
  const homeNow = () => client?.home ?? world.home;
  function openStand(uid) {
    const o = !editor.active && objectOf(homeNow(), uid);
    if (!o || o.kind !== 'stand') return;
    closeModal(); book.close();
    const opener = document.activeElement;
    const onClose = () => { modal = null; };
    modal = canEdit
      ? openStandDialog({ container: root, loadout: loadoutOf(o), owned: getContext().owned, reducedMotion, opener, grantOf, onSave: (loadout) => saveHome((h) => withOutfit(h, uid, loadout)), onDone: () => { onClose(); flash('Outfit saved'); }, onCancel: onClose })
      : openStandCard({ container: root, loadout: loadoutOf(o), entries: entries(), ownerName, reducedMotion, opener, onClose });
  }
  function openTrophy(uid) {
    const o = !editor.active && objectOf(homeNow(), uid);
    if (!o || o.kind !== 'trophy') return;
    const card = trophyCard(o.ref, { entries: entries(), owner });
    if (!card) return;
    closeModal(); book.close();
    const earned = [...(getContext().trophies ?? [])];
    modal = openTrophyCard({
      container: root, card, canEdit, opener: document.activeElement,
      choices: canEdit ? swapChoices(homeNow(), uid, earned).map((t) => ({ id: t.id, name: t.name })) : [],
      onSwap: (ref) => saveHome((h) => withTrophy(h, uid, ref, earned)).then(() => flash('Trophy swapped')),
      onPutAway: () => saveHome((h) => withoutTrophy(h, uid)).then(() => flash('Trophy put away')),
      onClose: () => { modal = null; },
    });
  }
  const view = canEdit ? createEditView({ container: root, world, editor, getContext, openStand, onLeave: () => { home.hidden = false; drawHome(); } }) : null;

  const onKey = (e) => { if (e.key === 'Escape' && book.isOpen && !document.querySelector('.hm-modal') && !editor.active) book.close(); };
  window.addEventListener('keydown', onKey);
  drawHome();

  let starting = false;
  const api = {
    openGuestbook() { book.open(); },
    closeGuestbook() { book.close(); },
    openStand, openTrophy,
    get modalOpen() { return !!modal; },
    // Fetches the latest copy first (fewer conflicts), then enters edit mode. Resolves to true when edit mode started.
    async startEdit() {
      if (!canEdit || editor.active || starting) return false;
      starting = true; book.close();
      try { await client.refresh?.(); } catch { /* offline: edit the copy we have */ }
      starting = false;
      if (editor.active) return true;
      editor.start();
      return true;
    },
    stopEdit() { editor.cancel(); },
    get editing() { return editor.active; },
    state: () => editor.state(), // for tests and the dev page
    dispose() {
      window.removeEventListener('keydown', onKey); clearTimeout(toastTimer); closeModal();
      if (editor.active) editor.cancel();
      offBook(); offClient?.(); offEditor(); view?.dispose(); book.dispose(); root.remove();
    },
  };
  return api;
}
