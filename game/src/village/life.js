// One interaction at a time, whether a tap hits a mesh, E selects the nearest
// target or a keeper hands the player over to the counter.
import { createVenues } from './art/venues.js';
import { createActivities } from './activities.js';
import { createJournal } from './journal.js';
import { createVillagers } from './villagers.js';
import { openPlotPicker } from './plot-picker.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function createVillageLife({
  hud, view, district, me, names, store, plots, reducedMotion, now = Date.now, sunLongitude,
  onEnterHall, ride, launchBoat, travelTo, visitHome,
}) {
  const { scene, camera } = view;
  const { root, notify, openPanel } = hud;
  const venues = createVenues({ district, camera });
  view.addScenery(venues.root);
  const journal = createJournal({ root, scene, district, me, names, openPanel, notify, travelTo, visitHome, store });
  const activities = createActivities({
    root, scene, district, me, now, reducedMotion, notify, openPanel, ride, launchBoat, onEnterHall,
    openJournal: () => journal.open('journal'), record: journal.record,
  });
  let walker = district.spawn;
  const visitVenue = venue => activities.use(venue, walker);
  const residents = createVillagers({ district, scene, reducedMotion, now, sunLongitude, openPanel, notify, visitVenue });

  // A large World has many villages but only a few nearby counters.
  const interactiveVenues = district.venues.filter(v => v.kind !== 'fair');
  const counters = new Map(interactiveVenues.map(v => [v.id, v]));
  let local = [], x = Infinity, z = Infinity;
  function nearby(pose) {
    if (Math.abs(pose.x - x) > 8 || Math.abs(pose.z - z) > 8) {
      x = pose.x;
      z = pose.z;
      local = interactiveVenues.filter(v => Math.abs(v.x - x) <= 12 && Math.abs(v.z - z) <= 12);
    }
    const site = journal.nearby(pose);
    if (site) return site;
    let best = residents.nearby(pose);
    let range = best ? distance(pose, best) : Infinity;
    for (const venue of local) {
      const d = distance(pose, venue);
      if (d <= venue.radius && d <= range) {
        best = venue;
        range = d;
      }
    }
    return best;
  }

  function use(target) {
    if (counters.get(target.id) === target) return visitVenue(target);
    if (target.landing) return journal.use(target);
    return residents.use(target);
  }

  function open(page) {
    if (hud.busy) return;
    activities.cancel();
    if (page === 'plots') {
      if (plots) openPlotPicker({ plots, district, openPanel, notify, travelTo });
    } else journal.open(page);
  }

  return {
    roots: [venues.root, residents.root, journal.root],
    target: id => counters.get(id) ?? journal.targets.find(t => t.id === id) ?? residents.targets.find(t => t.id === id),
    nearby, use, open, setPeers: activities.setPeers, syncHomes: journal.syncHomes,
    get busy() { return hud.busy; },
    get running() { return activities.activity === 'guild'; },
    cancel() { return hud.closePanel?.() || activities.cancel(); },
    update(dt, pose) {
      walker = pose;
      activities.update(dt, pose);
      if (activities.activity) pose.activity = activities.activity;
      journal.update(dt, pose);
    },
    draw(dt, pose, look) {
      venues.update(dt, pose, look);
      residents.update(dt, pose, look);
    },
    dispose() {
      activities.dispose();
      residents.dispose();
      journal.dispose();
      venues.dispose();
    },
  };
}
