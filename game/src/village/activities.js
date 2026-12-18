// A single opt-in session owns its panel or live course. Presence is only an
// audience: a snapshot cannot start, advance or complete a local game.
import { node, action } from './activities/ui.js';
import { startCircuit } from './activities/circuit.js';
import { fish, strike, play, pack, read } from './activities/booths.js';

const booths = new Map([
  ['harbour', ['Fishing & skiffs', fish]], ['forge', ['Shape a horseshoe', strike]],
  ['tavern', ['Echo the bells', play]], ['market', ['Pack an order', pack]],
  ['library', ['Field notes', read]],
]);

export function createActivities({
  root, scene, district, me, reducedMotion, now, notify, openPanel, openJournal, ride, launchBoat, onEnterHall, record,
}) {
  let session, disposed = false, peers = [];
  // Includes the attendant beside the counter; the tighter E / tap radius
  // belongs to the central Village interaction picker.
  const near = (venue, pose) => Math.hypot(pose.x - venue.x, pose.z - venue.z) <= 5;

  function setPeers(snapshot) {
    if (disposed) return;
    peers = snapshot;
    if (!session) return;
    const { venue, audience } = session;
    const radius = venue.kind === 'guild' ? 32 : 6;
    let count = 0;
    for (const peer of peers) {
      if (peer.activity === venue.id && peer.id !== me && !peer.travel &&
        Math.hypot(peer.x - venue.x, peer.z - venue.z) <= radius) count++;
    }
    const label = count ? `${count} other${count === 1 ? '' : 's'} playing nearby` : '';
    if (audience.textContent !== label) audience.textContent = label;
    audience.hidden = !count;
  }

  function cancel() {
    if (!session) return false;
    const old = session;
    session = undefined;
    old.game?.dispose?.();
    old.close?.();
    return true;
  }

  function use(venue, pose) {
    if (disposed || !venue || !near(venue, pose)) return false;
    if (venue.enterable && onEnterHall) {
      cancel();
      onEnterHall(venue);
      return true;
    }
    const { kind } = venue, booth = booths.get(kind);
    if (!booth && kind !== 'guild' && kind !== 'stable') return false;
    if (session?.running && session.venue.id === venue.id) return true;
    cancel();
    if (kind === 'stable') {
      ride(venue);
      return true;
    }
    if (pose.travel) {
      notify('Come back on foot.');
      return true;
    }

    const content = node('div', 'va-booth');
    const audience = node('small', 'va-audience');
    const current = session = { venue, audience, joined: false };
    setPeers(peers);
    const button = (label, fn) => action(label, () => {
      if (session === current && !current.running) fn();
    });
    function leave(fn) {
      cancel();
      fn();
    }
    function finish(id, detail = {}) {
      current.joined = false;
      record(id, detail)?.catch?.(() => {
        if (!disposed) notify('Could not save to your journal.');
      });
    }
    if (kind === 'guild') {
      const route = node('div', 'va-route');
      for (const stop of ['1 · Square', '2 · Bridge', '3 · Guild']) route.append(node('span', '', stop));
      content.append(route,
        node('p', '', 'Stay by the Guild until the start. Run through the gold markers in order, on foot. Starts every five seconds.'),
        button('Join run', () => {
          current.joined = current.running = true;
          current.close();
          current.close = undefined;
          current.game = startCircuit({
            scene, district, root, venue, pose, audience, now, reducedMotion, cancel, notify, finish,
          });
        }));
    } else {
      current.game = booth[1]({
        content, button, now, reducedMotion, finish,
        join() { current.joined = true; },
        stop() { current.joined = false; },
        launch: () => leave(() => launchBoat(venue)),
        journal: () => leave(openJournal),
      });
    }
    content.append(audience);
    current.close = openPanel({
      kicker: venue.name, title: booth?.[0] ?? 'Brook circuit', content,
      onClose() {
        if (session === current && !current.running) {
          current.close = undefined;
          cancel();
        }
      },
    });
    return true;
  }

  return {
    use, setPeers, cancel,
    get activity() { return session?.joined ? session.venue.id : undefined; },
    update(dt, pose) {
      if (!session) return;
      const { game, venue, running } = session;
      if (pose.travel || (!running && !near(venue, pose))) {
        cancel();
        return;
      }
      game?.update?.(pose);
    },
    dispose() {
      disposed = true;
      cancel();
      peers = [];
    },
  };
}
