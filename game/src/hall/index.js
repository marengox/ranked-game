// Shared village hall scene (#hall/<venueId>): reuses Home's world, controller, occupants & voxel
// characters with no edit mode, authoritative multiplayer seating (up to 48 players), Guild Hall
// live trophy/crest hydration, and live interactive tabletop games (Poker, Chess, Checkers, Liar's Dice).
import * as THREE from 'three';
import '../home/home.css';
import '../home/hud.css';
import '../hud/tools/buttons.css';
import './hall.css';
import './tables/tables.css';
import { createWorld } from '../home/world.js';
import { createController } from '../home/controller.js';
import { createOccupants } from '../home/occupants.js';
import { spawnOf } from '../home/grid.js';
import { createCharacter } from '../voxel/character.js';
import { PLAYERS } from '../game/world.js';
import { HALL_CAPACITY, hallLayout, hallMeta, hallTables } from '../game/halls.js';
import { trophyById } from '../game/trophies.js';
import { uiIcon } from '../assets/icons/ui.js';
import { esc } from '../hud/dom.js';
import { hydrateGuildHall } from './guild-display.js';
import { createTableClient, createTableOverlay, GAME_TITLES } from './tables/index.js';

const MOVE_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'e']);

export function openHall({
  container, venueId, me = null, game = null, data = null, reducedMotion = false,
  live = undefined, preview = false,
  onExit = () => {}, onDoor = onExit, onMove = () => {}, onOpenTable = null,
  peers = [], sharedSeats = false, sky,
}) {
  const meta = hallMeta(venueId);
  if (!meta) throw Object.assign(new Error(`Unknown hall "${venueId}"`), { code: 'bad_place' });
  const baseLayout = hallLayout(venueId);
  const tables = hallTables(venueId);
  const tableByUid = new Map(tables.map((t) => [t.uid, t]));
  const tableById = new Map(tables.map((t) => [t.tableId, t]));
  const tableBySeatKey = new Map();
  for (const t of tables) for (const s of t.seats) tableBySeatKey.set(s.seatKey, { table: t, seatIndex: s.seatIndex });

  const guildData = meta.kind === 'guild' ? hydrateGuildHall(baseLayout, data) : null;
  const layout = guildData ? guildData.layout : baseLayout;
  const honors = guildData ? guildData.honors : null;

  const playerNames = new Map([
    ...PLAYERS.map((p) => [p.id, p.name]),
    ...((data?.board?.players ?? []).map((p) => [p.id, p.name ?? p.id])),
  ]);
  const nameOf = (id) => playerNames.get(id) ?? id;

  const isLiveTables = Boolean((live ?? sharedSeats) && !preview && me);
  let disposed = false, world = null, ctl = null, observer = null, toastTimer = 0;
  let currentPeers = Array.isArray(peers) ? peers.slice() : [];
  let nearbyTable = null;
  const offs = [];

  const root = document.createElement('div');
  root.className = 'hw hl';
  root.dataset.hall = venueId;
  root.dataset.hallKind = meta.kind;
  root.innerHTML = `<canvas class="hw-canvas" tabindex="-1" aria-label="${esc(meta.name)}: click the floor to walk, a seat to sit, stairs to climb, or a game table to play. Press E near stairs or tables."></canvas>`;
  container.innerHTML = '';
  container.append(root);
  const canvas = root.querySelector('canvas');

  // ---- HUD ----
  const hudEl = document.createElement('div');
  hudEl.className = 'hw-hud';
  hudEl.innerHTML = `
    <nav class="box hw-bar" aria-label="${esc(meta.name)}">
      <button type="button" class="ib bar hw-back" data-back title="Back to Village" aria-label="Back to Village">${uiIcon('back')}<span>VILLAGE</span></button>
      <span class="sep"></span>
      <span class="hl-meta">
        <span class="hl-title">
          <span class="hl-name">${esc(meta.name)}</span>
          <span class="hl-sub" data-floor>${esc(layout.spaces[0]?.name ?? meta.subtitle)}</span>
        </span>
      </span>
      <span class="hl-pill" data-occupancy title="Players in this hall"><span class="hl-dot" aria-hidden="true"></span><span data-occ-count>1 / ${HALL_CAPACITY}</span></span>
      ${honors ? '<button type="button" class="ib bar hl-honors-btn" data-honors title="Guild Honors & Trophies">HONORS</button>' : ''}
    </nav>
    <div class="box hw-tag" hidden></div>
    <div class="box hw-stair" data-stair-prompt hidden></div>
    <button type="button" class="box hl-table-prompt" data-table-prompt hidden></button>
    <div class="box hw-toast" hidden role="status" aria-live="polite"></div>
  `;
  root.append(hudEl);

  const floorEl = hudEl.querySelector('[data-floor]');
  const occEl = hudEl.querySelector('[data-occ-count]');
  const tagEl = hudEl.querySelector('.hw-tag');
  const stairEl = hudEl.querySelector('[data-stair-prompt]');
  const tablePromptEl = hudEl.querySelector('[data-table-prompt]');
  const toastEl = hudEl.querySelector('.hw-toast');

  function toast(text, ms = 3600) {
    if (!text) return;
    clearTimeout(toastTimer);
    toastEl.textContent = text;
    toastEl.hidden = false;
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms);
  }

  function setTag(info) {
    if (!info) { tagEl.hidden = true; return; }
    tagEl.innerHTML = `<b>${esc(info.title)}</b>${info.sub ? `<small>${esc(info.sub)}</small>` : ''}`;
    tagEl.hidden = false;
    const w = Math.max(tagEl.offsetWidth || 240, 180);
    const h = Math.max(tagEl.offsetHeight || 48, 44);
    const left = Math.min(window.innerWidth - w - 12, Math.max(12, info.x + 14));
    const top = Math.min(window.innerHeight - h - 12, Math.max(12, info.y - 10));
    tagEl.style.left = `${left}px`;
    tagEl.style.top = `${top}px`;
  }

  function updateOccupancy() {
    const count = Math.min(HALL_CAPACITY, currentPeers.length + (me ? 1 : 0));
    occEl.textContent = `${count} / ${HALL_CAPACITY}`;
  }

  // ---- Guild Hall Live Honors Panel ----
  let honorsPanel = null;
  if (honors) {
    honorsPanel = document.createElement('aside');
    honorsPanel.className = 'box hl-honors';
    honorsPanel.hidden = true;
    honorsPanel.setAttribute('aria-label', 'Guild Honors');
    const crestsHtml = honors.topPlayers.length
      ? `<ul class="hl-crest-list">${honors.topPlayers.map((p) => `
          <li class="hl-crest-row">
            <span class="hl-crest-badge"><i class="hl-crest-swatch" style="--crest:${esc(p.color)}"></i>#${p.position} ${esc(p.name)}</span>
            <span class="hl-crest-stat">${esc(p.rankName)} &middot; ${p.rating} LP</span>
          </li>`).join('')}</ul>`
      : '<p class="hl-empty">No ranked standings recorded yet.</p>';
    const trophiesHtml = honors.trophies.length
      ? `<ul class="hl-trophy-list">${honors.trophies.map((t) => `
          <li class="hl-trophy-row">
            <strong>${esc(t.name)}</strong>
            <span class="hl-crest-stat">${esc(t.subtitle)}</span>
          </li>`).join('')}</ul>`
      : '<p class="hl-empty">Defeat monthly raid bosses to claim pedestals on the north dais.</p>';
    honorsPanel.innerHTML = `
      <div class="hl-honors-head">
        <h2>${esc(honors.seasonName)}</h2>
        <button type="button" class="hl-close" data-close-honors aria-label="Close">&times;</button>
      </div>
      <div>
        <p class="hl-section-label">Top-Rank Heraldic Crests</p>
        ${crestsHtml}
      </div>
      <div>
        <p class="hl-section-label">Raid &amp; Season Trophies</p>
        ${trophiesHtml}
      </div>
    `;
    root.append(honorsPanel);
    const honorsBtn = hudEl.querySelector('[data-honors]');
    honorsBtn?.addEventListener('click', () => { honorsPanel.hidden = !honorsPanel.hidden; });
    honorsPanel.querySelector('[data-close-honors]')?.addEventListener('click', () => { honorsPanel.hidden = true; });
  }

  // ---- Live Tabletop Client & Interactive Overlay ----
  function seatedMapFor(table) {
    const bySeat = new Map();
    const mySeatKey = ctl?.state().seat?.key ?? null;
    if (me && mySeatKey && table.seatKeys.includes(mySeatKey)) {
      bySeat.set(mySeatKey, { id: me, name: nameOf(me), mine: true });
    }
    for (const p of currentPeers) {
      if (p.seat && table.seatKeys.includes(p.seat)) {
        bySeat.set(p.seat, { id: p.id, name: nameOf(p.id), mine: false });
      }
    }
    return bySeat;
  }

  function sitIn3DChair(table, preferredSeatIndex = null) {
    if (!world || !ctl) return;
    const mySeatKey = ctl.state().seat?.key ?? null;
    if (mySeatKey && table.seatKeys.includes(mySeatKey)) return;
    const taken = seatedMapFor(table);
    const preferredKey = Number.isInteger(preferredSeatIndex) ? table.seatKeys[preferredSeatIndex] : null;
    const openKey = (preferredKey && !taken.has(preferredKey))
      ? preferredKey
      : table.seatKeys.find((k) => !taken.has(k));
    if (!openKey) return;
    const seat = world.seats.find((s) => s.key === openKey && s.approach);
    if (!seat || ctl.state().level !== seat.level) return;
    const pt = world.project(seat.x, seat.y, seat.z);
    ctl.tap({ clientX: pt.x, clientY: pt.y });
  }

  function standFrom3DChair(table) {
    if (!ctl) return;
    const curSeat = ctl.state().seat;
    if (!curSeat || !table.seatKeys.includes(curSeat.key)) return;
    if (curSeat.approach) {
      ctl.teleport(curSeat.approach[0] + 0.5, curSeat.approach[1] + 0.5);
    } else {
      ctl.resolveSeat(curSeat.key, false);
    }
  }

  const tableClient = createTableClient({
    place: `hall/${venueId}`,
    live: isLiveTables,
    preview,
    me,
  });

  const tableOverlay = createTableOverlay({
    root,
    client: tableClient,
    hallTables: tables,
    me,
    getSeated3D: seatedMapFor,
    onSit3D: sitIn3DChair,
    onStand3D: standFrom3DChair,
    onOpenChange: (tid) => {
      if (tid) setTag(null);
    },
    toast,
  });

  function liveOccupiedCount(table) {
    const srv = tableClient.getTable(table.tableId);
    if (srv) return srv.occupiedSeats;
    return seatedMapFor(table).size;
  }

  function openTable(tableOrId, { watch = false } = {}) {
    const table = typeof tableOrId === 'string' ? tableById.get(tableOrId) : tableOrId;
    if (!table) return;
    setTag(null);
    tableOverlay.open(table.tableId);
    const bySeat = seatedMapFor(table);
    const mySeatIndex = table.seatKeys.findIndex((k) => bySeat.get(k)?.mine);
    onOpenTable?.({ table, venueId, mode: watch ? 'watch' : 'play', mySeatIndex, seated: [...bySeat.entries()] });
  }

  function closeTable() {
    tableOverlay.close();
  }

  hudEl.querySelector('[data-back]')?.addEventListener('click', () => onDoor());
  tablePromptEl.addEventListener('click', () => { if (nearbyTable) openTable(nearbyTable); });

  let pendingSky = sky;
  const handle = {
    world: null,
    tables,
    tableClient,
    honors,
    dispose,
    ready: null,
    openTable,
    closeTable,
    setSky(next) { pendingSky = next; world?.setSky(next); },
    setStatus(text) { if (text) toast(text, 4800); },
    cancelExit: () => ctl?.cancelExit(),
  };

  function findNearbyTable(state) {
    const mySeat = state.seat?.key ? tableBySeatKey.get(state.seat.key) : null;
    if (mySeat) return mySeat.table;
    let best = null, bestDist = 2.6;
    for (const t of tables) {
      if (t.level !== state.level) continue;
      const entry = world?.objectEntry(t.uid);
      const px = entry?.place.x ?? (t.at[0] + 0.5);
      const pz = entry?.place.z ?? (t.at[1] + 0.5);
      const d = Math.hypot(state.x - px, state.z - pz);
      if (d < bestDist) { bestDist = d; best = t; }
    }
    return best;
  }

  async function init() {
    const scheme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    const make = (id, extra = {}) => createCharacter({
      THREE, player: id, appearance: game?.appearances?.[id], loadout: game?.loadouts?.[id] ?? {}, reducedMotion, ...extra,
    });
    world = createWorld({ canvas, container: root, home: layout, scheme, reducedMotion });
    handle.world = world;
    handle.controller = () => ctl;
    if (pendingSky) world.setSky(pendingSky);

    const spawn = spawnOf(world.home);
    const people = new Map();
    const addPerson = (id) => {
      let character;
      try { character = make(id); } catch (error) { console.warn(`hall: no character for "${id}"`, error); return null; }
      const avatar = world.addCharacter(character);
      avatar.id = id;
      const remove = avatar.remove;
      avatar.remove = () => { people.delete(id); remove(); };
      people.set(id, avatar);
      return avatar;
    };

    const stairLabel = ({ from, to }) => {
      const name = world.home.spaces.find((s) => s.id === to.space)?.name ?? 'Next floor';
      return (to.level > from.level ? 'Up to ' : 'Down to ') + name;
    };

    const labelOf = ({ kind, obj, def, stair, x, y }) => {
      if (stair) return { title: stairLabel(stair), sub: 'Click to climb or press E nearby', x, y };
      if (obj?.data?.tableId) {
        const t = tableByUid.get(obj.uid);
        const count = t ? liveOccupiedCount(t) : 0;
        return { title: t?.label ?? def?.name ?? 'Game Table', sub: `${GAME_TITLES[t?.game] ?? ''} · ${count}/${t?.maxSeats ?? 2} seated · Click or E`, x, y };
      }
      if (obj?.data?.playerName) {
        return { title: `#${obj.data.position} ${obj.data.playerName}`, sub: `${obj.data.rankName} · ${obj.data.rating} LP`, x, y };
      }
      if (obj?.data?.guildTrophy) {
        return { title: obj.data.title, sub: obj.data.subtitle, x, y };
      }
      const [title, sub] = {
        seat: [def?.name ?? 'Seat', obj?.data?.tableId ? 'Sit at this table' : 'Walk up and sit'],
        trophy: [trophyById(obj?.ref)?.name ?? 'Trophy', 'Guild Hall Trophy'],
        passage: ['Doorway', 'Walk through'],
        door: ['Exit to Village', `Step outside ${meta.name}`],
      }[kind] ?? [def?.name ?? kind, ''];
      return { title, sub, x, y };
    };

    // owner: null + ownerOnline: true guarantees createOccupants never parks a fake offline resident.
    const cast = createOccupants({ world, me, owner: null, make: addPerson });
    const { mine } = cast;

    handle.setPeers = (next, _ownerOnline, decision) => {
      currentPeers = Array.isArray(next) ? next.slice() : [];
      cast.setPeers(currentPeers, true, decision?.accepted ? decision : ctl?.state().seat);
      if (decision) ctl?.resolveSeat(decision.key, decision.accepted);
      updateOccupancy();
      if (tableOverlay.isOpen()) tableOverlay.refreshView();
    };
    handle.setPeers(currentPeers, true);
    offs.push(world.onFrame(cast.update));

    if (mine) {
      // Register overlay keyboard interceptor BEFORE createController so Escape closes the
      // tabletop overlay cleanly without standing the 3D avatar up, and WASD doesn't walk away
      // while playing at a table.
      const onKeyDown = (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const k = e.key.toLowerCase();
        if (tableOverlay.isOpen()) {
          if (k === 'escape') {
            e.preventDefault();
            e.stopImmediatePropagation();
            closeTable();
            return;
          }
          if (!e.target?.closest?.('input, textarea, select, [contenteditable="true"]') && MOVE_KEYS.has(k)) {
            e.stopImmediatePropagation();
          }
          return;
        }
        if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
        if (k === 'e' && !e.repeat && !ctl?.nearbyStair) {
          const tbl = ctl ? findNearbyTable(ctl.state()) : null;
          if (tbl) {
            e.preventDefault();
            e.stopImmediatePropagation();
            openTable(tbl);
          }
        }
      };
      window.addEventListener('keydown', onKeyDown, true);
      offs.push(() => window.removeEventListener('keydown', onKeyDown, true));

      ctl = createController({
        world, avatar: mine, start: spawn, reducedMotion, canSit: cast.canSit, sharedSeats,
        onUse: ({ obj }) => {
          if (obj?.data?.guildTrophy) {
            toast(`${obj.data.title} — ${obj.data.subtitle}`);
            if (honorsPanel) honorsPanel.hidden = false;
          }
        },
        onHover: (info) => setTag(info && labelOf(info)),
        onExit: () => onDoor(),
        onBlocked({ reason }) {
          if (reason === 'seat-occupied') toast('Someone is sitting here.');
          if (reason === 'no-safe-cell') toast('No clear place to stand. Use Village to leave.', 6000);
        },
      });

      offs.push(world.onTap((e) => {
        if (tableOverlay.isOpen()) return;
        const hit = world.pick(e.clientX, e.clientY);
        const tbl = hit?.object ? tableByUid.get(hit.object) : null;
        if (tbl) { openTable(tbl); return; }
        const obj = hit?.object ? world.home.objects.find((o) => o.uid === hit.object) : null;
        if (obj?.data?.playerName) {
          toast(`#${obj.data.position} ${obj.data.playerName} — ${obj.data.rankName} (${obj.data.rating} LP)`);
          if (honorsPanel) honorsPanel.hidden = false;
          return;
        }
        ctl.tap(e);
      }));

      let hoverAt = 0;
      const onPointerMove = (e) => {
        if (tableOverlay.isOpen()) return;
        const now = performance.now();
        if (e.buttons || now - hoverAt < 60) return;
        hoverAt = now;
        const hit = world.pick(e.clientX, e.clientY);
        const tbl = hit?.object ? tableByUid.get(hit.object) : null;
        if (tbl) {
          world.setHover(tbl.uid);
          canvas.style.cursor = 'pointer';
          setTag(labelOf({ kind: 'table', obj: world.home.objects.find((o) => o.uid === tbl.uid), x: e.clientX, y: e.clientY }));
          return;
        }
        const obj = hit?.object ? world.home.objects.find((o) => o.uid === hit.object) : null;
        if (obj?.data?.playerName) {
          world.setHover(obj.uid);
          canvas.style.cursor = 'pointer';
          setTag(labelOf({ kind: 'banner', obj, x: e.clientX, y: e.clientY }));
          return;
        }
        ctl.hover(e.clientX, e.clientY);
      };
      const onPointerLeave = () => { ctl.clearHover(); setTag(null); };
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerleave', onPointerLeave);
      offs.push(() => {
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerleave', onPointerLeave);
      });

      let lastSeatKey = null;
      offs.push(world.onFrame((dt) => {
        ctl.update(dt);
        const state = ctl.state();
        const { x, z, yaw, level, mode, seat, seatRequest } = state;
        const room = world.nav.spaceAt(level, Math.floor(x), Math.floor(z));
        if (room && floorEl.textContent !== room.name) floorEl.textContent = room.name;

        const stair = ctl.nearbyStair;
        if (stair) {
          stairEl.textContent = `${stairLabel(stair)} · Press E`;
          stairEl.hidden = false;
          tablePromptEl.hidden = true;
        } else {
          stairEl.hidden = true;
          nearbyTable = findNearbyTable(state);
          const hasReturnPill = Boolean(!tableOverlay.isOpen() && tableClient.mySeatedTable());
          if (nearbyTable && !tableOverlay.isOpen() && !hasReturnPill) {
            const occ = liveOccupiedCount(nearbyTable);
            tablePromptEl.textContent = `${nearbyTable.label} (${occ}/${nearbyTable.maxSeats}) · Press E to Play / Watch`;
            tablePromptEl.hidden = false;
          } else {
            tablePromptEl.hidden = true;
          }
        }

        const seatKey = seat?.key ?? null;
        if (seatKey !== lastSeatKey) {
          const prevInfo = lastSeatKey ? tableBySeatKey.get(lastSeatKey) : null;
          const nextInfo = seatKey ? tableBySeatKey.get(seatKey) : null;
          lastSeatKey = seatKey;

          // Sitting down in a 3D table chair automatically joins the table and opens the overlay
          if (nextInfo) {
            const { table: tbl, seatIndex } = nextInfo;
            const srv = tableClient.getTable(tbl.tableId);
            if (isLiveTables && !srv?.seated) {
              tableClient.sit(tbl.tableId, seatIndex).catch((err) => {
                // If specific seat was taken by a bot/player, retry any open seat
                if (err?.code === 'seat_taken') {
                  tableClient.sit(tbl.tableId).catch((e2) => toast(e2?.message || 'Seat unavailable'));
                } else {
                  toast(err?.message || 'Unable to sit at table');
                }
              });
            }
            if (!tableOverlay.isOpen()) openTable(tbl);
            else tableOverlay.refreshView();
          } else if (prevInfo && !nextInfo) {
            // Physically standing up & walking away from a 3D table chair leaves that server table
            const srv = tableClient.getTable(prevInfo.table.tableId);
            if (isLiveTables && srv?.seated) {
              tableClient.stand(prevInfo.table.tableId).catch(() => {});
            }
            if (tableOverlay.isOpen()) tableOverlay.refreshView();
          }
        }

        world.setFollow({
          x: room ? x + ((room.x0 + room.x1) / 2 - x) * 0.12 : x,
          z: room ? z + ((room.z0 + room.z1) / 2 - z) * 0.12 : z,
          y: ctl.position.y + 0.8,
        });
        onMove({ x, z, yaw, level, mode: mode === 'walk' ? 'walk' : 'idle', seat: seatRequest ?? seat?.key });
      }));
    }

    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => world?.resize());
      observer.observe(root);
    }
    updateOccupancy();
    if (disposed) dispose();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    clearTimeout(toastTimer);
    observer?.disconnect();
    for (const off of offs) try { off(); } catch {}
    offs.length = 0;
    tableOverlay.dispose();
    tableClient.dispose();
    ctl?.dispose();
    world?.dispose();
    root.remove();
  }

  handle.ready = init();
  return handle;
}
