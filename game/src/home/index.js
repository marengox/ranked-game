// Home owns its saved revision, renderer, characters and editor.
import { loadHome } from '../game/home-client.js';
import * as THREE from 'three';
import { createWorld } from './world.js';
import { createController } from './controller.js';
import { createHomeHud } from './hud.js';
import { spawnOf } from './grid.js';
import { createOccupants } from './occupants.js';
import { createCharacter } from '../voxel/character.js';
import { PLAYERS } from '../game/world.js';
import { defaultHome, validateHome } from '../game/home.js';
import { mountHomeUi } from './ui/index.js';
import { trophyById } from '../game/trophies.js';

const esc = (s) => String(s).replace(/[<>&"]/g, '');

export function openHome({
  container, owner, me = null, game = null, reducedMotion = false, homeOptions = {},
  onExit = () => {}, onDoor = onExit, onMove = () => {}, peers = [], ownerOnline = false, sharedSeats = false, sky,
}) {
  let client;
  const { preview = false } = homeOptions;
  const player = PLAYERS.find((p) => p.id === owner);
  const ownerName = player?.name ?? owner;
  let disposed = false, world = null, ctl = null, hud = null, ui = null, observer = null, offs = [];
  const root = document.createElement('div');
  root.className = 'hw';
  root.dataset.owner = owner;
  root.innerHTML = '<canvas class="hw-canvas" tabindex="-1" aria-label="A player home: click the floor to walk, a chair to sit, or stairs to climb. Press E near stairs."></canvas><div class="hw-loading" role="status">OPENING HOME</div>';
  container.innerHTML = '';
  container.append(root);
  const canvas = root.querySelector('canvas'), loading = root.querySelector('.hw-loading');
  let pendingSky = sky;
  const handle = {
    world: null, dispose, ready: null,
    setSky(next) { pendingSky = next; world?.setSky(next); },
    setStatus(text) { if (text) hud?.toast(text, 4800); },
    canLeave: signal => ui.canLeave?.(signal) ?? true,
    cancelExit: () => ctl?.cancelExit(),
    refresh: minVersion => client.refresh({ strict: true, minVersion }),
  };

  function fail(error) {
    console.warn('home:', error);
    if (disposed) return;
    loading.innerHTML = `<div class="box"><div>${esc(ownerName)}'S HOME</div><p>${esc(error?.message ?? error)}</p><button type="button">Back</button></div>`;
    loading.querySelector('button').addEventListener('click', () => onExit());
  }

  async function init() {
    client = await loadHome({ owner, me, game, ...homeOptions });
    if (disposed) { client.stop(); return; }
    let home = client.home;
    const v = validateHome(home);
    if (!v.ok) { console.warn('home: the stored home is not valid, showing the default', v.errors); home = defaultHome(); }
    const scheme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    const make = (id, extra = {}) => createCharacter({ THREE, player: id, appearance: game?.appearances?.[id], loadout: game?.loadouts?.[id] ?? {}, reducedMotion, ...extra });
    world = createWorld({
      canvas, container: root, home, scheme, reducedMotion,
      makeFigure: (obj) => createCharacter({ THREE, player: owner, mannequin: true, loadout: obj.data?.loadout ?? {}, reducedMotion }),
    });
    handle.world = world;
    handle.controller = () => ctl;
    if (pendingSky) world.setSky(pendingSky);
    hud = createHomeHud({ root, owner, ownerName, me, onBack: () => onExit() });

    // Walking players and the offline resident share the same character factory.
    const spawn = spawnOf(world.home);
    const people = new Map();
    const addPerson = (id) => {
      let character;
      try { character = make(id); } catch (error) { console.warn(`home: no character for "${id}"`, error); return null; }
      const avatar = world.addCharacter(character);
      avatar.id = id;
      const remove = avatar.remove;
      avatar.remove = () => { people.delete(id); remove(); };
      people.set(id, avatar);
      return avatar;
    };
    // the label over what a click would use
    const stairLabel = ({ from, to }) => {
      const name = world.home.spaces.find(s => s.id === to.space).name;
      return (to.level > from.level ? 'Up to ' : 'Down to ') + name;
    };
    const labelOf = ({ kind, obj, def, stair, x, y }) => {
      if (stair) return { title: stairLabel(stair), sub: 'Click to climb or press E nearby', x, y };
      const owner$ = Boolean(client.canEdit);
      const [title, sub] = {
        seat: [def?.name ?? 'Seat', 'Walk up and sit'],
        lectern: ['Guestbook', owner$ ? 'Read the entries' : 'Read it and sign'],
        stand: ['Armor stand', owner$ ? 'Change its outfit' : 'See its outfit'],
        trophy: [trophyById(obj?.ref)?.name ?? 'Trophy', owner$ ? 'See it, swap it or put it away' : 'Who won it, and when'],
        passage: ['Doorway', 'Walk through'],
        door: ['Front door', 'Leave the home'],
      }[kind] ?? [kind, ''];
      return { title, sub, x, y };
    };
    const cast = createOccupants({ world, me, owner, make: addPerson });
    const { mine } = cast;
    handle.setPeers = (next, online, decision) => {
      // Update occupants first: a grant can coincide with the previous sitter
      // leaving, or the offline resident settling into a different chair.
      cast.setPeers(next, online, decision?.accepted ? decision : ctl?.state().seat);
      if (decision && !world.editMode) ctl?.resolveSeat(decision.key, decision.accepted);
    };
    handle.setPeers(peers, ownerOnline);
    offs.push(world.onFrame(cast.update));
    if (mine) {
      ctl = createController({
        world, avatar: mine, start: spawn, reducedMotion, canSit: cast.canSit, sharedSeats,
        onGuestbook: () => (ui?.openGuestbook ? ui.openGuestbook() : hud.toast('The guestbook is not ready yet')),
        onUse: ({ kind, uid }) => {
          const open = kind === 'stand' ? ui?.openStand : ui?.openTrophy;
          if (open) { hud.setTag(null); open(uid); } else hud.toast('That is not ready yet');
        },
        onHover: (info) => hud.setTag(info && labelOf(info)),
        onExit: onDoor,
        onBlocked({ reason }) {
          if (reason === 'seat-occupied') hud.toast('Someone is sitting here.');
          if (reason === 'no-safe-cell') hud.toast('No clear place to stand. Use Back to leave.', 6000);
        },
      });
      offs.push(world.onTap((e) => ctl.tap(e)));
      let hoverAt = 0;
      const onMove = (e) => { const now = performance.now(); if (e.buttons || now - hoverAt < 60) return; hoverAt = now; ctl.hover(e.clientX, e.clientY); };
      canvas.addEventListener('pointermove', onMove);
      canvas.addEventListener('pointerleave', () => ctl.clearHover());
      offs.push(() => canvas.removeEventListener('pointermove', onMove));
      let before = null, frameTimer = 0;
      offs.push(world.on('editmode', (on) => {
        ctl.setPaused(on);
        clearTimeout(frameTimer);
        if (on) { before = world.rig.state(); frameTimer = setTimeout(() => world.frameRoom(ui?.state().space, { animate: true }), 400); }
        else if (before) { world.setInsets({}); world.rig.set({ azimuth: before.azimuth, polar: before.polar, distance: before.distance }, { animate: true }); before = null; }
      }));
      offs.push(() => clearTimeout(frameTimer));
    }
    if (mine) offs.push(world.onFrame((dt) => {
      ctl.update(dt);
      const { x, z, yaw, level, mode, seat, seatRequest } = ctl.state();
      const room = world.nav.spaceAt(level, Math.floor(x), Math.floor(z));
      const stair = ctl.nearbyStair;
      hud.setStair(stair && stairLabel(stair));
      // Stay close to the player through a doorway; keep the original framing
      // in a starter Home. Edit mode follows the selected room instead.
      const bias = !room ? 0 : world.home.spaces.length === 1 ? 0.4 : 0.15;
      world.setFollow({
        x: bias ? x + ((room.x0 + room.x1) / 2 - x) * bias : x,
        z: bias ? z + ((room.z0 + room.z1) / 2 - z) * bias : z,
        y: ctl.position.y + 0.8,
      });
      onMove({ x, z, yaw, level, mode: mode === 'walk' ? 'walk' : 'idle', seat: seatRequest ?? seat?.key });
    }));

    // A preview may have a chair in hand. Only a published layout or the
    // departure from edit mode changes the floor under an occupant.
    function settle() {
      if (world.editMode) return;
      cast.reconcile(ctl?.state().seat);
      ctl?.reconcile();
    }
    offs.push(world.on('home', settle), world.on('editmode', settle));

    // A Save announces its stored copy before the editor receives the reply. While
    // editing, only the editor can decide what to show (including later private edits).
    offs.push(client.on('change', ({ kind, home }) => {
      if (kind === 'home' && !ui?.editing && validateHome(home).ok) world.setHome(home);
    }));
    offs.push(game?.on?.('change', () => {
      for (const [id, a] of people) { a.character.setLoadout(game.loadouts?.[id] ?? {}); a.character.setAppearance?.(game.appearances?.[id]); }
    }) ?? (() => {}));
    // the sky, once the host has given one, decides the light; until then (and without one) the page's scheme does
    observer = new MutationObserver(() => { if (!pendingSky) world.setScheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'); });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    // Where the panels of home-edit's UI may go: below the HUD's bar (top left) and the Guestbook / Edit home buttons (top right), beside the
    // bar for the edit toolbar. Measured, because the bars' sizes follow the window (fonts); home-ui.css reads the variables.
    const setVar = (name, px) => { const v = Math.round(px) + 'px'; if (root.style.getPropertyValue(name) !== v) root.style.setProperty(name, v); };
    const shown = (el) => (el && !el.hidden && !el.closest('[hidden]') && el.getClientRects().length ? el.getBoundingClientRect() : null);
    function layout() {
      const rr = root.getBoundingClientRect(), gap = 8, edge = 12;
      const nav = shown(hud.bar.querySelector('.hw-bar')), tools = shown(root.querySelector('.hm-home'));
      setVar('--hm-left', nav ? nav.right - rr.left + gap : edge);
      setVar('--hm-top-l', nav ? nav.bottom - rr.top + gap : edge);
      setVar('--hm-top-r', tools ? tools.bottom - rr.top + gap : nav ? nav.bottom - rr.top + gap : edge);
      setVar('--hm-bottom', edge);
    }
    layout();
    const layoutObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null;
    layoutObserver?.observe(root);
    offs.push(() => layoutObserver?.disconnect());

    // edit mode brings panels (catalog dock, toolbar, inspector, status): frame the room in the free part of the canvas
    let insetAt = 0;
    offs.push(world.onFrame((dt, t) => {
      if (t - insetAt < 0.25) return;
      insetAt = t;
      layout();
      const W = innerWidth, H = innerHeight, i = { left: 0, right: 0, top: 0, bottom: 0 };
      if (world.editMode) for (const el of hud.ui.querySelectorAll('.hm-panel')) {
        if (el.hidden || el.closest('[hidden]')) continue;
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        if (r.left < 40 && r.width <= W * 0.45) i.left = Math.max(i.left, r.right);
        else if (r.right > W - 40 && r.width <= W * 0.45) i.right = Math.max(i.right, W - r.left);
        else if (r.top < 120) i.top = Math.max(i.top, r.bottom);
        else if (r.bottom > H - 120) i.bottom = Math.max(i.bottom, H - r.top);
      }
      world.setInsets(i);
    }));

    ui = mountHomeUi({ container: hud.ui, world, client, game, me, owner, reducedMotion, preview });
    await world.ready;
    if (disposed) return;
    loading.remove();
    root.dataset.ready = 'true';
    root.dispatchEvent(new CustomEvent('home-ready', { bubbles: true }));
  }

  handle.ready = init().catch(fail);

  function dispose() {
    if (disposed) return;
    disposed = true;
    offs.forEach((off) => { try { off(); } catch { /* already gone */ } });
    offs = [];
    observer?.disconnect();
    try { ui?.dispose?.(); } catch (error) { console.warn('home: ui dispose', error); }
    ctl?.dispose();
    hud?.dispose();
    world?.dispose();
    client?.stop?.();
    root.remove();
  }
  return handle;
}
