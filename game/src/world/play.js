// A destination is prepared without disturbing the visible scene. Navigation
// asks the editor to leave before admitting a player, then mounts it once.
import { getJson } from '../data/index.js';
import { loadHome, savedHomeStage } from '../game/home-client.js';
import { estateStage } from '../game/estate.js';
import { hallLayout } from '../game/halls.js';
import { createJournalStore } from './journal.js';
import { createPlots } from './plots.js';
import { spawnOf } from '../home/grid.js';
import { createDistrict } from './district.js';
import { createTravel } from './travel.js';
import { worldSkyAt } from './weather.js';

const statusText = {
  reconnecting: 'Reconnecting…',
  superseded: 'You’re playing in another tab.',
  home_full: 'This home already has twelve visitors.',
  hall_full: 'This hall is full (48 players).',
  unavailable: 'Unable to connect to the village.',
};

const importScene = kind => kind === 'home'
  ? import('../home/index.js')
  : kind === 'hall'
    ? import('../hall/index.js')
    : import('../village/index.js');

export function hallDoorSpawn(district, venueId) {
  const venue = district.venues?.find(v => v.id === venueId);
  if (!venue) return district.spawn;
  const front = venue.front ?? { x: 0, z: 1 };
  const defaultYaw = Math.atan2(front.x, front.z);
  if (venue.door && Number.isFinite(venue.door.x) && Number.isFinite(venue.door.z)) {
    const door = {
      x: venue.door.x,
      z: venue.door.z,
      yaw: Number.isFinite(venue.door.yaw) ? venue.door.yaw : defaultYaw,
    };
    if (!district.clear || district.clear(door.x, door.z)) return door;
  }
  const stepped = { x: venue.x + front.x * 1.2, z: venue.z + front.z * 1.2, yaw: defaultYaw };
  if (!district.clear || district.clear(stepped.x, stepped.z)) return stepped;
  const base = { x: venue.x, z: venue.z, yaw: defaultYaw };
  return !district.clear || district.clear(base.x, base.z) ? base : district.spawn;
}

export function createWorldPlay({ data, game, container, live, clock, reducedMotion, offline, loadScene = importScene }) {
  const { me, demo } = data;
  const shared = live && !!me;
  const travel = createTravel({ enabled: shared });
  let active = null, latestVersion = 0;

  const addressBook = createPlots({ data, live, storage: offline?.storage });
  let district, store, streetRequest = 0;

  // The layout includes all offered plots. A promotion or a deliberate move
  // changes occupancy, never the terrain, roads or another player's Gate.
  function layout({ seed, addresses, surveySize }) {
    if (district?.seed !== seed || (surveySize && surveySize !== district.lots.length)
        || addresses.some(a => a.slot >= district.lots.length)) {
      district = createDistrict({ seed, addresses, surveySize });
      store = createJournalStore({ data, live, seed, storage: offline?.storage });
    } else if (district.syncHomes(addresses)) active?.view.syncHomes?.();
    return district;
  }

  async function readWorld(streetOnly = false) {
    if (data.source === 'fixture') {
      const district = addressBook.fixtureDistrict();
      for (const address of district.addresses) {
        address.stage = savedHomeStage(address.id, { preview: demo, storage: offline?.storage });
      }
      return { district };
    }
    const query = demo ? '?demo=1' : streetOnly ? '?district=1' : '';
    return getJson('api/world' + query);
  }

  async function refreshWorld() {
    const request = ++streetRequest, here = active;
    if (!here) return;
    const { district: next } = await readWorld(true);
    if (request !== streetRequest || here !== active || next.seed !== district.seed) return;
    // A growing roster can extend the survey on the next entry. Don't send
    // an active walker to a parcel that has not been graded here yet.
    const addresses = next.addresses.filter(a => a.slot < district.lots.length);
    if (district.syncHomes(addresses)) here.syncHomes();
  }


  async function load({ kind, id }, signal) {
    const previous = active;
    signal.addEventListener('abort', () => {
      if (active === previous) previous?.view.cancelExit?.();
    }, { once: true });
    const home = kind === 'home', hall = kind === 'hall', indoor = home || hall;
    const hallDoc = hall ? hallLayout(id) : null;
    if (hall && !hallDoc) throw Object.assign(new Error('No such hall'), { code: 'bad_place' });
    const [snapshot, scene, client] = await Promise.all([
      readWorld(),
      loadScene(kind),
      home ? loadHome({ owner: id, me, game, preview: demo, strict: live, ...offline }) : null,
    ]);
    signal.throwIfAborted();
    const district = layout(snapshot.district);
    const gate = home
      ? district.homes.find(h => h.id === id)?.gate ?? district.spawn
      : hall
        ? hallDoorSpawn(district, id)
        : previous?.kind === 'hall' && !id
          ? hallDoorSpawn(district, previous.id)
          : district.homes.find(h => h.id === id)?.gate ?? district.spawn;
    const start = home ? spawnOf(client.home) : hall ? spawnOf(hallDoc) : gate;
    const place = home ? 'home/' + id : hall ? 'hall/' + id : 'village';
    let weather = snapshot.weather, received = performance.now(), position = gate;
    const sky = () => weather ? worldSkyAt(weather, position.x, position.z, performance.now() - received) : clock.get();
    let room, view, peers = [], ownerOnline = live, status;
    function onPeers(next, online, decision) {
      peers = next;
      ownerOnline = online;
      view?.setPeers(peers, online, decision);
    }
    function onStatus(next) {
      status = statusText[next];
      view?.setStatus(status);
    }
    function onMove(pose) {
      room.move(pose);
      if (!indoor && weather) {
        position = pose;
        view.setSky(sky());
      }
    }

    function syncHomes() {
      if (!indoor) return view.syncHomes();
      if (home) position = district.homes.find(h => h.id === id)?.gate ?? district.spawn;
      if (weather) view.setSky(sky());
    }
    const plots = addressBook.canChoose && {
      read: addressBook.read,
      async select(choice) {
        const result = await addressBook.select(choice);
        if (active?.view === view) {
          // A selection response has addresses, not interiors. Keep the
          // published stages and supersede any earlier in-flight street read.
          streetRequest++;
          const stages = new Map(district.homes.map(h => [h.id, h.stage]));
          const addresses = result.district.addresses.filter(a => a.slot < district.lots.length)
            .map(a => ({ ...a, stage: stages.get(a.id) ?? 0 }));
          if (district.syncHomes(addresses)) syncHomes();
        }
        return result;
      },
    };

    function mount({ back, door }) {
      const options = { container, me, game, reducedMotion, sky: sky(), onExit: back, onMove };
      view = home
        ? scene.openHome({ ...options, owner: id, client, preview: demo, onDoor: door, peers, ownerOnline, sharedSeats: shared })
        : hall
          ? scene.openHall({ ...options, venueId: id, data, live, preview: demo, onExit: door ?? back, onDoor: door ?? back, peers, sharedSeats: shared })
          : scene.openVillage({
            ...options, district, players: data.board.players, spawn: start, store, plots,
            now: () => weather ? weather.at + performance.now() - received : Date.now(),
            sunLongitude: weather?.sun.lon ?? 0,
            fromHome: previous?.kind === 'home' && previous.id === id ? id : undefined,
            onEnter(owner) { location.hash = '#home/' + owner; },
            onEnterHall(venue) { const vid = typeof venue === 'string' ? venue : venue?.id; if (vid) location.hash = '#hall/' + vid; },
          });
      if (!indoor) view.setPeers(peers);
      if (status) view.setStatus(status);
      active = { view, kind, id, client, syncHomes };
      // Keep sunlight and storms moving at rest. Indoors we sample the Gate / hall doorway.
      const tick = weather && setInterval(() => view.setSky(sky()), indoor ? 15000 : 500);
      const offClock = !weather && clock.onChange(next => view.setSky(next));
      // Entry and each normal poll may get one provisional report. Check the
      // shared cache once after the provider deadline, without delaying entry.
      let followUp;
      function checkPending() {
        if (weather?.refreshAfterMs) followUp = setTimeout(() => refresh(false), weather.refreshAfterMs);
      }
      async function refresh(allowFollowUp = true) {
        try {
          const next = await readWorld();
          if (active?.view !== view) return;
          weather = next.weather;
          received = performance.now();
          view.setSky(sky(), { refresh: true });
          if (allowFollowUp) checkPending();
        } catch { /* keep the last shared sky until the next weather update */ }
      }
      checkPending();
      const poll = weather && setInterval(refresh, 5 * 60_000);
      return {
        ready: view.ready,
        canLeave: view.canLeave,
        dispose() {
          if (offClock) offClock();
          clearInterval(tick);
          clearInterval(poll);
          clearTimeout(followUp);
          active = null;
          room.dispose();
          view.dispose();
        },
      };
    }

    mount.admit = async () => {
      // Loading precedes the leave prompt. Bring along the accepted Home,
      // never the editor draft or an older pre-Save street snapshot.
      if (!indoor && previous?.client) {
        const building = district.homes.find(h => h.id === previous.id);
        if (building) building.stage = Math.max(building.stage, estateStage(previous.client.home));
      }
      if (client && live) await client.refresh({ strict: true, minVersion: latestVersion });
      room = await travel.enter({ place, initial: { ...start, mode: 'idle' }, onPeers, onStatus, signal });
      signal.addEventListener('abort', () => room.dispose(), { once: true });
    };
    return mount;
  }

  return {
    load, refreshWorld,
    get home() { return active?.kind === 'home' ? active.view : null; },
    get hall() { return active?.kind === 'hall' ? active.view : null; },
    get village() { return active?.kind === 'village' ? active.view : null; },
    refresh(version) {
      latestVersion = version;
      return active?.view.refresh?.(version);
    },
    error(error, hud) {
      const text = statusText[error.code] ?? 'Could not open that place. Please try again.';
      if (active) active.view.setStatus(text);
      else hud.message(text);
      console.warn('Travel:', error);
    },
  };
}
