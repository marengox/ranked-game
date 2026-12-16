// A land survey shows the immediate neighbourhood of one offered parcel.
// It never reveals a journal tile, unlocks a landmark or moves a walker.
import { printTile } from './journal/map.js';
import { JOURNAL_CELL_SIZE } from '../world/journal.js';
import { node } from './activities/ui.js';

function survey(district, slot) {
  const lot = district.lots[slot];
  const { center: { x, y, z }, village } = lot;
  let water = false, rise = 0;
  for (let i = -20; i <= 20; i += 4) for (let j = -20; j <= 20; j += 4) {
    if (i * i + j * j > 400) continue;
    const cell = district.site(x + i, z + j);
    if (cell.surface === 'water') water = true;
    rise = Math.max(rise, cell.y - y);
  }
  const trees = district.woods.treesIn(x - 20, z - 20, x + 20, z + 20).length;
  const traits = [];
  if (water) traits.push('Waterside');
  if (trees >= 18) traits.push('Woodland');
  if (rise >= 4 || y >= 8) traits.push('Highlands');
  if (!village) traits.push('Capital');
  if (!traits.length) traits.push('Meadow');
  const hub = district.villages[village];
  const steps = Math.round(Math.hypot(hub.x - x, hub.z - z));
  const name = village ? 'Village ' + (village + 1) : 'Capital';
  return { slot, lot, traits, name, steps };
}

function preview(canvas, district, { center, gate }) {
  const size = JOURNAL_CELL_SIZE, scale = 4;
  const w = canvas.width = 5 * size * scale, h = canvas.height = 4 * size * scale;
  const c = canvas.getContext('2d');
  c.imageSmoothingEnabled = false;
  for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
    const tile = printTile(canvas.ownerDocument, district, center.x - 40 + i * size, center.z - 32 + j * size);
    c.drawImage(tile, i * size * scale, j * size * scale, size * scale, size * scale);
  }
  c.fillStyle = '#57364866';
  c.fillRect(w / 2 - 24, h / 2 - 24, 48, 48);
  for (const [colour, line] of [['#402338', 6], ['#ffe566', 3]]) {
    c.lineWidth = line;
    c.strokeStyle = colour;
    c.strokeRect(w / 2 - 24, h / 2 - 24, 48, 48);
    c.fillStyle = colour;
    const r = line + 2;
    c.fillRect(w / 2 + (gate.x - center.x) * scale - r, h / 2 + (gate.z - center.z) * scale - r, 2 * r, 2 * r);
  }
  c.fillStyle = '#263447';
  c.fillRect(w - 24, 5, 19, 20);
  c.fillStyle = '#ffefc5';
  c.font = 'bold 13px monospace';
  c.fillText('N', w - 18, 20);
}

function button(label, fn) {
  const el = node('button', 'ib vp-action', label);
  el.type = 'button';
  el.addEventListener('click', fn);
  return el;
}

export function openPlotPicker({ plots, district, openPanel, notify, travelTo }) {
  const content = node('div', 'vp-book');
  const note = node('div', 'vp-note', 'Reading the land survey…');
  note.setAttribute('role', 'status');
  content.append(note);
  let closed = false, saving = false;
  const close = openPanel({
    title: 'Choose a plot', kicker: 'Land registry', content,
    onClose() { closed = true; },
  });

  async function read(message) {
    let snapshot;
    try {
      snapshot = await plots.read();
    } catch {
      if (!closed) content.replaceChildren(node('p', '', 'Could not read the land survey.'), button('Try again', () => read(message)));
      return;
    }
    if (closed) return;
    const { available, slot: from } = snapshot;
    const choices = available.filter(slot => district.lots[slot]).map(slot => survey(district, slot));
    note.textContent = message ?? 'Your plot · No. ' + (from + 1) + '   /   ' + choices.length + ' available';
    content.replaceChildren(note);
    if (!choices.length) {
      note.textContent = 'No available land in this survey. Re-enter the Village for a new survey.';
      return;
    }
    const filters = node('div', 'vp-filters');
    const columns = node('div', 'vp-columns'), list = node('div', 'vp-list scroll');
    const detail = node('div', 'vp-detail'), canvas = node('canvas', 'vp-land');
    const title = node('strong', 'vp-title'), info = node('div', 'vp-info');
    const actions = node('div', 'vp-actions');
    columns.append(list, detail);
    detail.append(canvas, title, info, actions);
    content.append(filters, columns);
    const rows = new Map();
    const controls = new Map();
    function select(choice) {
      if (saving) return;
      const { name, slot, traits, lot, steps } = choice;
      for (const [row, plot] of rows) row.setAttribute('aria-pressed', String(plot === choice));
      preview(canvas, district, lot);
      canvas.setAttribute('aria-label', 'Survey of plot ' + (slot + 1) + '. Gold marks the yard and Gate. North is up.');
      title.textContent = name + ' · No. ' + (slot + 1);
      info.textContent = traits.join(' · ') + ' · ' + steps + ' steps from the square. Gold marks your yard and Gate.';
      actions.replaceChildren(button('Move Home here', () => {
        info.textContent = 'Release plot ' + (from + 1) + ' and move to ' + (slot + 1) + '? Your rooms and furniture move with you.';
        const confirm = button('Confirm move', async () => {
          if (closed || saving) return;
          saving = true;
          confirm.disabled = true;
          confirm.textContent = 'Moving…';
          let result;
          try {
            result = await plots.select({ from, slot });
          } catch (error) {
            saving = false;
            if (closed) return;
            return read(error.status === 409 ? 'Availability changed. Choose again.'
              : 'Move not confirmed. Check your current plot before trying again.');
          }
          if (closed) return;
          close();
          const gate = district.lots[result.slot]?.gate;
          const arrived = gate && travelTo(gate);
          notify('Home moved to plot ' + (result.slot + 1) + (arrived ? '.' : '. Visit your Gate from the map.'));
        });
        const cancel = button('Not yet', () => select(choice));
        actions.replaceChildren(cancel, confirm);
        cancel.focus();
      }));
    }

    for (const choice of choices) {
      const row = button('', () => select(choice));
      row.dataset.slot = String(choice.slot);
      row.append(node('strong', '', 'No. ' + (choice.slot + 1)),
        node('small', '', choice.name + ' · ' + choice.traits[0]));
      rows.set(row, choice);
      list.append(row);
    }
    function filter(label) {
      if (saving) return;
      for (const [key, b] of controls) b.setAttribute('aria-pressed', String(key === label));
      for (const [row, choice] of rows) row.hidden = label !== 'All' && !choice.traits.includes(label);
      list.scrollTop = 0;
      select(choices.find(c => label === 'All' || c.traits.includes(label)));
    }
    for (const label of ['All', 'Capital', 'Waterside', 'Woodland', 'Highlands', 'Meadow']) {
      if (label !== 'All' && !choices.some(c => c.traits.includes(label))) continue;
      const b = button(label, () => filter(label));
      controls.set(label, b);
      filters.append(b);
    }
    filter('All');
  }
  void read();
}
