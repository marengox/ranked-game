// One lease, one request in flight. createTravel owns scene handoffs; this
// module owns sequence numbers, movement, retries and destination reservations.
const MOVING_MS = 150, IDLE_MS = 1000, DEADLINE_MS = 5000;

function poseOf(place, { x, z, yaw, mode, travel, activity, level, seat }) {
  if (place === 'village') return { x, z, yaw, mode, travel, activity };
  const pose = { x, z, yaw, mode, level };
  if (mode === 'idle' && typeof seat === 'string' && seat) pose.seat = seat;
  return pose;
}
const changed = (a, b) => a.x !== b.x || a.z !== b.z || a.yaw !== b.yaw || a.mode !== b.mode ||
  a.travel !== b.travel || a.activity !== b.activity || a.level !== b.level;

// Only a stable Village roster can receive indexed poses. Replace whole
// poses so dismounting or finishing an activity removes those fields too.
function peersOf(data, crowd) {
  if (Array.isArray(data.peers)) return data.peers;
  if (!crowd || !Number.isSafeInteger(data.revision) || data.revision < crowd.revision || !Array.isArray(data.changes)) return;
  if (!data.changes.length) return crowd.peers;
  const peers = crowd.peers.slice();
  for (const row of data.changes) {
    if (!Array.isArray(row)) return;
    const [index, x, z, yaw, mode, travel, activity] = row;
    if (!Number.isInteger(index) || !peers[index] || !Number.isFinite(x) || !Number.isFinite(z) ||
        !Number.isFinite(yaw) || (mode !== 'walk' && mode !== 'idle')) return;
    const pose = { id: peers[index].id, x, z, yaw, mode };
    if (travel) pose.travel = travel;
    if (activity) pose.activity = activity;
    peers[index] = pose;
  }
  return peers;
}

export function createPresence({
  enabled = true, place, initial, resume: previous, onPeers = () => {}, onStatus = () => {},
  fetchFn = (...args) => fetch(...args), page = globalThis, document: doc = globalThis.document,
}) {
  if (!enabled) return { ready: Promise.resolve('disabled'), move() {}, dispose() {} };

  let admit;
  const ready = new Promise((resolve) => { admit = resolve; });
  let pose = poseOf(place, initial), lease, seq = 0, retryMs = 500, status;
  // Releasing and reclaiming the same seat supersedes the original request.
  let seatRevision = 0;
  let crowd, pending, confirming = false, holdingPeers = false;
  let timer, request, idle = false, stopped = false, away = false;
  const hidden = () => away || doc?.visibilityState === 'hidden';

  function report(next) {
    const prior = status;
    status = next;
    if (next === 'online') holdingPeers = false;
    else if (prior === 'online' || holdingPeers) {
      // A missed reply invalidates indexed poses, not Village membership.
      // Keep the scene for one retry only; Home occupancy must clear at once.
      crowd = undefined;
      holdingPeers = prior === 'online' && next === 'reconnecting' && place === 'village';
      if (!holdingPeers) onPeers([], false);
    }
    if (prior !== next) onStatus(next);
  }

  async function post(body, options) {
    return fetchFn('api/presence', {
      method: 'POST', mode: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), ...options,
    });
  }
  function leave(token) {
    // The server also expires the lease if the page goes away before delivery.
    if (token) post({ type: 'leave', lease: token }, { keepalive: true }).catch(() => {});
  }

  function pause() {
    clearTimeout(timer);
    idle = false;
    request?.abort();
    request = null;
  }
  function stop(reason) {
    if (stopped) return;
    stopped = true;
    pause();
    doc?.removeEventListener('visibilitychange', visibility);
    page.removeEventListener?.('pagehide', hide);
    page.removeEventListener?.('pageshow', show);
    pending?.finish(reason === 'disposed' ? 'aborted' : reason);
    admit(reason);
    if (!away && reason !== 'superseded') leave(lease);
    if (reason !== 'disposed') report(reason);
  }

  function schedule(ms) {
    clearTimeout(timer);
    idle = ms === IDLE_MS && status === 'online';
    timer = setTimeout(poll, ms);
  }
  function retry() {
    if (!lease) return stop('unavailable'); // never repeat an unconfirmed takeover
    pending?.finish('unavailable');
    report('reconnecting');
    if (!stopped && !hidden()) schedule(retryMs);
    retryMs = Math.min(4000, retryMs * 2);
  }

  // Queue behind any in-flight move (including confirmation of the previous
  // arrival). A reservation is never a fresh join. On cancellation, the next
  // higher-sequence move stays in the original place and releases the hold.
  function transfer(next, signal) {
    if (stopped) return status === 'superseded' ? status : 'unavailable';
    if (!lease || hidden() || (status !== 'online' && !(confirming && request))) return 'unavailable';
    return new Promise((resolve) => {
      function finish(result) {
        signal.removeEventListener('abort', abort);
        pending = null;
        resolve(result);
      }
      function abort() {
        const sent = pending.sent;
        finish('aborted');
        if (sent) { pause(); void poll(); }
      }
      pending = { ...next, pose: poseOf(next.place, next.initial), finish };
      signal.addEventListener('abort', abort);
      if (!request) { clearTimeout(timer); void poll(); }
    });
  }

  async function poll(resume = false) {
    if (stopped || hidden() || request) return;
    idle = false;
    const sentRevision = seatRevision;
    const joining = !lease || resume;
    const trip = joining ? null : pending;
    let body;
    if (joining) body = { type: 'join', place, pose, resume: lease ?? previous };
    else if (trip) {
      trip.sent = true;
      body = { type: 'transfer', place: trip.place, lease, seq: ++seq, pose: trip.pose };
    } else {
      body = { type: 'move', lease, seq: ++seq, pose };
      if (confirming) body.place = place;
      else if (crowd) body.since = crowd.revision;
    }
    const controller = new AbortController();
    request = controller;
    timer = setTimeout(() => {
      pause();
      pending?.finish('unavailable');
      if (trip) void poll();
      else retry();
    }, DEADLINE_MS);

    let response, data;
    try {
      response = await post(body, { signal: controller.signal });
      data = await response.json();
    } catch {
      // Network failures and invalid replies share the same bounded retry.
    }
    if (controller !== request) {
      if (joining && data?.ok && data.lease !== lease) leave(data.lease);
      return;
    }
    clearTimeout(timer);
    request = null;
    if (trip) trip.sent = false;
    if (data?.code === 'stale_lease') return stop('superseded');
    if (data?.code === 'expired' && !joining) return poll(true);
    if (trip) {
      if (response?.ok && data?.ok && data.lease === lease && data.place === trip.place) {
        // From this point the destination is admitted. Repeat the place on
        // movement until acknowledged, in case the first confirmation is lost.
        crowd = undefined;
        place = trip.place;
        pose = trip.pose;
        onPeers = trip.onPeers ?? (() => {});
        onStatus = trip.onStatus ?? (() => {});
        status = 'connecting';
        confirming = true;
        trip.finish('online');
      } else {
        trip.finish(data?.code === 'home_full' || data?.code === 'hall_full' ? data.code : 'unavailable');
      }
      return poll();
    }

    if (!response || response.status >= 500 || response.status === 429) return retry();
    if (!response.ok) {
      if (data?.code === 'home_full' || data?.code === 'hall_full') return stop(data.code);
      if (data?.code === 'stale_move') return retry();
      return stop('unavailable');
    }
    if (!data?.ok || data.place !== place ||
        typeof data.lease !== 'string' || !data.lease || (!joining && data.lease !== lease)) return retry();
    const peers = peersOf(data, body.since === undefined ? undefined : crowd);
    if (!peers) return retry();
    crowd = place === 'village' && Number.isSafeInteger(data.revision) ? { revision: data.revision, peers } : undefined;

    confirming = false;
    lease = data.lease;
    if (joining) seq = 0;
    retryMs = 500;
    if (hidden()) return;
    admit('online');
    report('online');
    if (stopped || request) return;
    const active = changed(pose, body.pose) || pose.mode === 'walk' || peers.some((p) => p.mode === 'walk');
    schedule(active ? MOVING_MS : IDLE_MS);
    const key = body.pose.seat;
    const decision = key && sentRevision === seatRevision && (data.seat === key || data.seat === null)
      ? { key, accepted: data.seat === key } : undefined;
    onPeers(crowd ? peers.slice() : peers, data.ownerOnline === true, decision);
    if ((pending || sentRevision !== seatRevision) && !request) { clearTimeout(timer); return poll(); }
  }

  function visibility() {
    if (hidden()) {
      // Let an initial join settle so we can resume its lease, not join twice.
      if (lease || !request) pause();
      pending?.finish('aborted');
      report('hidden');
    } else if (!status || status === 'hidden') {
      report(lease ? 'reconnecting' : 'connecting');
      void poll();
    }
  }
  function hide() {
    if (away) return;
    if (!lease) return stop('disposed');
    away = true;
    visibility();
    leave(lease);
  }
  function show() {
    away = false;
    visibility();
  }

  doc?.addEventListener('visibilitychange', visibility);
  page.addEventListener?.('pagehide', hide);
  page.addEventListener?.('pageshow', show);
  visibility();
  return {
    ready, transfer,
    get lease() { return lease; },
    move(next) {
      if (stopped) return;
      const update = poseOf(place, next);
      if (pose.seat !== update.seat || (pose.seat && pose.level !== update.level)) seatRevision++;
      else if (!changed(pose, update)) return;
      pose = update;
      if (idle) schedule(MOVING_MS);
    },
    dispose() { stop('disposed'); },
  };
}
