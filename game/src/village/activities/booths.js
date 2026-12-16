import { node, icon, status } from './ui.js';

// The same water and forge beats for everyone at a booth. Sample the
// clock on input too, so a dropped frame can't hold a window open.
export function fish({ content, button, join, stop, finish, now, launch, reducedMotion }) {
  const sea = node('div', 'va-sea'), float = icon('float'), catchArt = icon('fish');
  sea.append(float, catchArt);
  catchArt.hidden = true;
  const line = status('Cast, then reel in when the float dips.');
  let bite;
  function result(message, caught) {
    bite = undefined;
    cast.textContent = 'Cast line';
    float.hidden = caught;
    catchArt.hidden = !caught;
    sea.dataset.bite = 'false';
    float.style.transform = '';
    line.textContent = message;
    if (caught) finish('fishing');
    else stop();
  }
  function update() {
    if (!bite) return;
    const delta = now() - bite;
    if (delta >= 950) return result('It escaped! Watch for the next bite.', false);
    if (delta >= 0) {
      if (sea.dataset.bite !== 'true') {
        sea.dataset.bite = 'true';
        line.textContent = 'A bite! Reel in now!';
        float.style.transform = 'translateY(22px)';
      }
    } else if (!reducedMotion) float.style.transform = `translateY(${Math.round(Math.sin(delta / 210) * 4)}px)`;
  }
  const cast = button('Cast line', () => {
    const time = now();
    if (!bite) {
      join();
      bite = Math.ceil((time + 900) / 4000) * 4000;
      cast.textContent = 'Reel in';
      line.textContent = 'Waiting for a bite…';
      float.hidden = false;
      catchArt.hidden = true;
    } else if (time < bite) result('Too early. Wait for the float to dip.', false);
    else if (time >= bite + 950) result('It escaped! Try again.', false);
    else result('A silver bream! You let it slip back into the bay.', true);
  });
  content.append(sea, line, cast, button('Launch skiff', launch));
  return { update };
}

export function strike({ content, button, join, finish, now, reducedMotion }) {
  const heat = node('div', 'va-heat'), cursor = node('span', 'va-cursor');
  const shoe = icon('shoe'), line = status('Land three strikes while the iron glows gold.');
  const signal = node('strong', 'va-beat', 'Cold iron');
  heat.append(cursor);
  cursor.hidden = true;
  let hits, last;
  function update() {
    if (hits === undefined) return;
    const time = now(), beat = Math.floor(time / 2000), phase = time % 2000;
    const hot = Math.abs(phase - 1000) <= 300 && beat !== last;
    const cue = hot ? 'Strike now!' : 'Wait…';
    if (signal.textContent !== cue) {
      signal.textContent = cue;
      heat.dataset.hot = String(hot);
      shoe.dataset.hot = String(hot);
    }
    if (!reducedMotion) cursor.style.left = `${phase / 20}%`;
    return { hot, beat };
  }
  const hammer = button('Heat iron', () => {
    if (hits === undefined) {
      join();
      hits = 0;
      cursor.hidden = reducedMotion;
      hammer.textContent = 'Strike';
      line.textContent = '0 / 3 · Strike once per glow.';
    } else {
      const { hot, beat } = update();
      if (beat === last) return;
      last = beat;
      if (hot) hits++;
      line.textContent = `${hits} / 3 · ${hot ? 'Clean strike!' : 'Miss. Wait for the next glow.'}`;
      if (hits === 3) {
        hits = undefined;
        cursor.hidden = true;
        signal.textContent = 'Tempered';
        heat.dataset.hot = shoe.dataset.hot = 'false';
        line.textContent = 'A fresh horseshoe for the stables.';
        hammer.textContent = 'Heat iron';
        finish('forge-work');
        return;
      }
    }
    update();
  });
  content.append(shoe, signal, heat, line, hammer);
  return { update };
}

const notes = ['C', 'D', 'E', 'G'];
const melodies = [[0, 2, 1, 3], [3, 1, 0, 2], [2, 0, 3, 1], [0, 3, 2, 0]];
function chime(audio, key) {
  if (!audio || audio.state === 'closed') return;
  const tone = audio.createOscillator(), volume = audio.createGain(), t = audio.currentTime;
  tone.frequency.value = [523.25, 587.33, 659.25, 783.99][key];
  volume.gain.setValueAtTime(0.001, t);
  volume.gain.exponentialRampToValueAtTime(0.085, t + 0.015);
  volume.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
  tone.connect(volume).connect(audio.destination);
  tone.start(t);
  tone.stop(t + 0.56);
}

export function play({ content, button, join, finish, now }) {
  const row = node('div', 'va-keys'), line = status('Watch the four bells, then echo the tune.');
  let tune, started, shown, played, audio;
  const bells = notes.map((note, i) => {
    const key = button(note, () => {
      if (!tune || started !== undefined) return;
      chime(audio, i);
      if (tune[played] !== i) {
        played = 0;
        line.textContent = 'Not quite. Start again or replay the tune.';
      } else if (++played === tune.length) {
        tune = undefined;
        line.textContent = 'In harmony! The tavern rings with applause.';
        listen.textContent = 'Play tune';
        for (const bell of bells) bell.disabled = true;
        finish('music');
      } else line.textContent = `${played} / 4 · Keep going`;
    });
    key.disabled = true;
    key.append(icon('bell'));
    row.append(key);
    return key;
  });
  function update() {
    if (started === undefined) return;
    const index = Math.floor((now() - started) / 750);
    if (index === shown || index < 0) return;
    shown = index;
    for (const bell of bells) {
      bell.dataset.ring = 'false';
      bell.disabled = index < tune.length;
    }
    if (index < tune.length) {
      bells[tune[index]].dataset.ring = 'true';
      line.textContent = `Listen · ${notes[tune[index]]} · ${index + 1} / 4`;
      chime(audio, tune[index]);
    } else {
      started = undefined;
      listen.disabled = false;
      line.textContent = 'Your turn · 0 / 4';
    }
  }
  const listen = button('Play tune', () => {
    // Visual notes are sufficient with audio blocked or unavailable.
    if (!audio && globalThis.AudioContext) {
      try { audio = new AudioContext(); } catch { /* silent play */ }
    }
    join();
    started = now();
    tune ??= melodies[Math.floor(started / 60000) % melodies.length];
    played = 0;
    shown = -1;
    listen.textContent = 'Replay';
    listen.disabled = true;
    update();
  });
  content.append(row, line, listen);
  return { update, dispose: () => audio?.close() };
}

export function pack({ content, button, join, finish, now }) {
  const produce = ['Apple', 'Pear', 'Carrot'];
  const crates = node('div', 'va-keys'), basket = node('div', 'va-basket');
  const line = status(''), packed = [];
  let order = Math.floor(now() / 60000);
  const bins = produce.map(name => {
    const count = node('strong', 'va-need');
    const bin = button(name, () => {
      if (bin.disabled) return;
      join();
      const fruit = icon(name);
      packed.push(fruit);
      basket.append(fruit);
      show(left - 1);
      if (packed.length === 5) {
        line.textContent = 'Packed and ready for collection.';
        next.hidden = false;
        finish('market-order');
      }
    });
    const slot = node('div', 'va-slot');
    bin.append(icon(name));
    slot.append(bin, count);
    crates.append(slot);
    let left;
    function show(amount) {
      left = amount;
      count.textContent = left ? `${left} left` : 'Done';
      bin.disabled = !left;
    }
    return show;
  });
  function reset() {
    for (const el of packed) el.remove();
    packed.length = 0;
    const amounts = [[2, 1, 2], [1, 3, 1], [2, 2, 1]][order++ % 3];
    bins.forEach((fill, i) => fill(amounts[i]));
    line.textContent = 'Fill the basket. Pick the quantities above.';
    next.hidden = true;
  }
  const next = button('Next order', reset);
  reset();
  content.append(crates, line, basket, next);
}

export function read({ content, button, journal }) {
  const page = node('div', 'va-notes');
  page.append(icon('book'), node('strong', '', 'Notes from the road'),
    node('p', '', 'Follow the beach away from the pier. The old tide bell still stands above the sand.'),
    node('p', '', 'Take the north trail to Blue Pass. Look for a pennant above the stacked stones.'));
  content.append(page, button('Open journal', journal));
}
