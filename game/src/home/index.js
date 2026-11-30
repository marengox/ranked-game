// The player home: the route's entry point. OWNER: home-world worker. Read src/home/README.md for the world API that edit mode uses.
//   openHome({ container, owner, me, game, reducedMotion, onExit, homeOptions? }) -> { dispose(), world, controller(), setSky(sky), ready: Promise }
//     setSky(sky): the sky of docs/ranked-game.md "Sky" (window view, ambient and sun light, lamps); safe to call before the world exists (the
//     last one is applied as soon as it does). onToggleScheme is accepted and ignored: the home has no dark / light toggle, the scheme follows the sky.
//     container: an element the home fills (its own canvas, HUD and overlay); owner: whose home (a player id);
//     homeOptions: { preview, fetch } for loadHome (the demo flag and the offline fetch the game was loaded with)
//     me: the viewer's player id or null; game: the loadGame() result (appearances, loadouts, inventory); onExit(): back to the stage.
// Steps: load the home (src/game/home-client.js loadHome), build the world, put the characters in it
// (yours walks, the owner idles when you visit), then hand the world to home-edit's UI (src/home/ui/index.js mountHomeUi, which
// draws the Edit and Guestbook buttons and the panels; missing = no editing). dispose() frees everything.
import * as THREE from 'three';
import { createWorld } from './world.js';
import { createController, playClip, sitRoot, seatHeight } from './controller.js';
import { createHomeHud } from './hud.js';
import { spawnOf, ownerSpot, nearestFree, levelY } from './grid.js';
import { createCharacter } from '../voxel/character.js';
import { PLAYERS } from '../game/world.js';
import { defaultHome, validateHome } from '../game/home.js';
import { loadHome } from '../game/home-client.js';
import { trophyById } from '../game/trophies.js';

const uiModules = import.meta.glob('./ui/index.js');

const esc = (s) => String(s).replace(/[<>&"]/g, '');

export function openHome({ container, owner, me = null, game = null, reducedMotion = false, onExit = () => {}, onToggleScheme = null, homeOptions = {} }) {
  const player = PLAYERS.find((p) => p.id === owner);
  const ownerName = player?.name ?? owner;
  let disposed = false, world = null, ctl = null, hud = null, ui = null, client = null, observer = null, offs = [];
  const root = document.createElement('div');
  root.className = 'hw';
  root.dataset.owner = owner;
  root.innerHTML = '<canvas class="hw-canvas" tabindex="-1" aria-label="A player home: click the floor to walk, a chair to sit."></canvas><div class="hw-loading" role="status">OPENING HOME</div>';
  container.innerHTML = '';
  container.append(root);
  const canvas = root.querySelector('canvas'), loading = root.querySelector('.hw-loading');
  let pendingSky = null;
  const handle = { world: null, dispose, ready: null, setSky(sky) { pendingSky = sky; try { world?.setSky(sky); } catch (error) { console.warn('home: setSky', error); } } };

  function fail(error) {
    console.warn('home:', error);
    if (disposed) return;
    loading.innerHTML = `<div class="box"><div>${esc(ownerName)}'S HOME</div><p>${esc(error?.message ?? error)}</p><button type="button">Back</button></div>`;
    loading.querySelector('button').addEventListener('click', () => onExit());
  }

  async function init() {
    client = await loadHome({ owner, me, game, ...homeOptions });
    if (disposed) return;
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

    // the people: me walking, the owner idling when I visit
    const visiting = Boolean(me) && me !== owner, walker = me ?? null;
    const spawn = spawnOf(world.home);
    const people = new Map();
    const addPerson = (id) => {
      let character;
      try { character = make(id); } catch (error) { console.warn(`home: no character for "${id}"`, error); return null; }
      const avatar = world.addCharacter(character);
      avatar.id = id;
      people.set(id, avatar);
      return avatar;
    };
    // the label over what a click would use
    const labelOf = ({ kind, obj, def, x, y }) => {
      const owner$ = Boolean(client.canEdit);
      const [title, sub] = {
        seat: [def?.name ?? 'Seat', 'Walk up and sit'],
        lectern: ['Guestbook', owner$ ? 'Read the entries' : 'Read it and sign'],
        stand: ['Armor stand', owner$ ? 'Change its outfit' : 'See its outfit'],
        trophy: [trophyById(obj?.ref)?.name ?? 'Trophy', owner$ ? 'See it, swap it or put it away' : 'Who won it, and when'],
        door: ['Front door', 'Leave the home'],
      }[kind] ?? [kind, ''];
      return { title, sub, x, y };
    };
    const mine = walker ? addPerson(walker) : null;
    const theirs = visiting || !walker ? addPerson(owner) : null;
    if (mine) {
      ctl = createController({
        world, avatar: mine, start: spawn, reducedMotion,
        onGuestbook: () => (ui?.openGuestbook ? ui.openGuestbook() : hud.toast('The guestbook is not ready yet')),
        onUse: ({ kind, uid }) => {
          const open = kind === 'stand' ? ui?.openStand : ui?.openTrophy;
          if (open) { hud.setTag(null); open(uid); } else hud.toast('That is not ready yet');
        },
        onHover: (info) => hud.setTag(info && labelOf(info)),
        onExit: () => onExit(),
        onBlocked: () => {},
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
        if (on) { before = world.rig.state(); frameTimer = setTimeout(() => world.frameRoom(undefined, { animate: true }), 400); }
        else if (before) { world.setInsets({}); world.rig.set({ azimuth: before.azimuth, polar: before.polar, distance: before.distance }, { animate: true }); before = null; }
      }));
      offs.push(() => clearTimeout(frameTimer));
    }
    if (mine) offs.push(world.onFrame((dt) => {
      const p = ctl.position, sp = world.home.spaces.find((s) => s.level === 0) ?? world.home.spaces[0];
      const cx = sp.origin[0] + sp.size[0] / 2, cz = sp.origin[1] + sp.size[1] / 2;
      world.setFollow({ x: p.x + (cx - p.x) * 0.4, y: p.y + 0.8, z: p.z + (cz - p.z) * 0.4 });
      ctl.update(dt);
    }));

    // the owner waits somewhere: on a seat if the home has one, else in the middle of the room
    const placeOwner = () => {
      if (!theirs) { world.setBlockers([]); return; }
      const spot = ownerSpot(world.home, world.seats);
      if (!spot) { theirs.set(-100, 0, -100); return; }
      if (spot.seat) {
        const r = sitRoot(spot.seat);
        theirs.set(r.x, r.y, r.z, spot.yaw);
        playClip(theirs, 'sit', { seat: seatHeight(spot.seat) });
        world.setBlockers([]);
      } else {
        theirs.set(spot.x, levelY(0), spot.z, spot.yaw);
        playClip(theirs, 'idle');
        world.setBlockers([{ level: 0, x: spot.x, z: spot.z }]);
      }
    };
    // after an edit, nobody may stand inside what was just placed
    const settle = () => {
      placeOwner();
      if (!ctl) return;
      const p = ctl.position, st = ctl.state();
      if (st.mode === 'sitting' || st.mode === 'sit-down') return;
      if (!world.nav.clear(0, p.x, p.z) || !world.nav.free(0, Math.floor(p.x), Math.floor(p.z))) {
        const n = nearestFree(world.nav, 0, p.x, p.z);
        if (n) ctl.teleport(n.x, n.z);
      }
    };
    placeOwner();
    offs.push(world.on('home', settle));

    // the data and the world change under us
    offs.push(client.on?.('change', () => { if (client.home && validateHome(client.home).ok) world.setHome(client.home); }) ?? (() => {}));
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

    // home-edit's UI (Edit, Guestbook, catalog, panels): optional until it lands
    const loadUi = Object.values(uiModules)[0];
    if (loadUi) {
      try {
        const m = await loadUi();
        if (disposed) return;
        ui = m.mountHomeUi?.({ container: hud.ui, world, client, game, me, owner, reducedMotion }) ?? null;
      } catch (error) { console.warn('home: the home UI failed to load', error); }
    }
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
