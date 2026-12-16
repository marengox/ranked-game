import { JOURNAL_CELL_SIZE as size } from '../../world/journal.js';

const ink = '#17273e', cream = '#fff1be', gold = '#ffc754';
const surfaces = {
  water: '#3796aa', plank: '#ab6741', path: '#ffd38b', cobble: '#edba84',
  rock: '#928092', snow: '#e3f5e4', sand: '#f4d496',
};
const scales = [1, 2, 3, 5, 8];

// A hand-tinted elevation print. Every texel comes from the actual graded
// column, including the planks over water, not a straight line joining stops.
export function printTile(doc, district, left, top) {
  const tile = doc.createElement('canvas');
  tile.width = tile.height = size;
  const c = tile.getContext('2d');
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = left + i, z = top + j;
    const { y, green, surface } = district.site(x, z);
    c.fillStyle = surfaces[surface] ?? (green < 0.32 ? '#b3b763' : green < 0.56 ? '#92af5a' : '#76a565');
    c.fillRect(i, j, 1, 1);
    if (surface === 'water') {
      if ((x + 3 * z) % 9 || z % 3) continue;
      c.fillStyle = '#71cbbb';
    } else if (surface === 'grass' || surface === 'rock' || surface === 'snow') {
      // Narrow contour banks climbing from the valley to Blue Pass.
      c.fillStyle = y >= 2 && y % 2 === 0 ? '#4b374344'
        : y >= 10 ? '#fff2db3d' : y >= 5 ? '#fff2db22' : '#fff2db08';
    } else continue;
    c.fillRect(i, j, 1, 1);
  }
  // Clip roofs and crowns at the edge of the explored square.
  for (const { center: { x, z } } of district.homes) {
    if (x < left - 5 || x > left + size + 5 || z < top - 5 || z > top + size + 5) continue;
    c.fillStyle = '#794046';
    c.fillRect(x - left - 5, z - top - 4, 10, 8);
    c.fillStyle = '#cf6140';
    c.fillRect(x - left - 4, z - top - 4, 8, 6);
    c.fillStyle = '#fe9950';
    c.fillRect(x - left - 4, z - top - 4, 8, 2);
  }
  const grove = district.woods?.treesIn(left, top, left + size, top + size) ?? [];
  for (const { x, z } of [...district.trees, ...grove]) {
    const i = Math.floor(x - left), j = Math.floor(z - top);
    if (i < 0 || i >= size || j < 0 || j >= size) continue;
    c.fillStyle = '#28624b';
    c.fillRect(i - 1, j, 3, 1);
    c.fillStyle = '#437d4a';
    c.fillRect(i, j - 1, 1, 1);
  }
  return tile;
}

function arrow(c, x, y, angle, colour) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.beginPath();
  c.moveTo(0, -8);
  c.lineTo(6, 6);
  c.lineTo(0, 3);
  c.lineTo(-6, 6);
  c.closePath();
  c.lineWidth = 3;
  c.strokeStyle = ink;
  c.stroke();
  c.fillStyle = colour;
  c.fill();
  c.restore();
}

export function createChart(canvas, district, book, select) {
  const width = canvas.width = 360, height = canvas.height = 192;
  const c = canvas.getContext('2d');
  c.imageSmoothingEnabled = false;
  const cache = new Map(), stops = book.destinations();
  let focus = book.pose, level = 3, selected, pins, drag;

  function draw() {
    const scale = scales[level], span = scale * size;
    const ox = Math.round(width / 2 - focus.x * scale), oz = Math.round(height / 2 - focus.z * scale);
    c.fillStyle = ink;
    c.fillRect(0, 0, width, height);
    for (let i = Math.floor(-ox / span); ox + i * span < width; i++) {
      for (let j = Math.floor(-oz / span); oz + j * span < height; j++) {
        const key = i + ',' + j, x = ox + i * span, y = oz + j * span;
        if (!book.cells.has(key)) {
          c.fillStyle = '#20384e';
          c.fillRect(x, y, span - 1, span - 1);
          c.fillStyle = '#405468';
          c.fillRect(x + 2, y + 2, 1, 1);
          c.fillRect(x + span / 2, y + span / 2, 1, 1);
          continue;
        }
        let tile = cache.get(key);
        if (!tile) {
          tile = printTile(canvas.ownerDocument, district, i * size, j * size);
          if (cache.size >= 384) cache.delete(cache.keys().next().value);
          cache.set(key, tile);
        }
        c.drawImage(tile, x, y, span, span);
      }
    }
    pins = [];
    for (const { point, id } of stops) {
      const x = Math.round(ox + point.x * scale), y = Math.round(oz + point.z * scale);
      if (x < -6 || x > width + 6 || y < -6 || y > height + 6) continue;
      pins.push({ id, x, y });
      c.fillStyle = ink;
      c.fillRect(x - 5, y - 5, 11, 11);
      c.fillStyle = id === 'gate' ? '#f88667' : id.startsWith('place-') ? '#92f1ed' : gold;
      c.fillRect(x - 3, y - 3, 7, 7);
      c.fillStyle = ink;
      c.fillRect(x - 1, y - 1, 3, 3);
      if (selected === id) {
        c.lineWidth = 2;
        c.strokeStyle = cream;
        c.strokeRect(x - 8, y - 8, 16, 16);
      }
    }
    const { x, z, yaw } = book.pose;
    arrow(c, ox + x * scale, oz + z * scale, Math.PI - yaw, '#ffffff');
    c.fillStyle = ink;
    c.fillRect(width - 25, 5, 20, 30);
    c.fillStyle = cream;
    c.font = 'bold 11px monospace';
    c.fillText('N', width - 18, 16);
    arrow(c, width - 15, 26, 0, gold);
  }

  function centre(point, id) {
    focus = point;
    selected = id;
    draw();
  }
  function zoom(step) {
    level = Math.max(0, Math.min(scales.length - 1, level + step));
    draw();
  }
  function locate(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left) * width / rect.width, y: (e.clientY - rect.top) * height / rect.height };
  }
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    drag = { ...locate(e), focus, id: e.pointerId };
  });
  canvas.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    const point = locate(e), dx = point.x - drag.x, dy = point.y - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 2) return;
    drag.moved = true;
    centre({ x: drag.focus.x - dx / scales[level], z: drag.focus.z - dy / scales[level] }, selected);
  });
  canvas.addEventListener('pointerup', e => {
    if (drag?.id !== e.pointerId) return;
    if (!drag.moved) {
      const p = locate(e);
      const pin = pins.find(pin => Math.hypot(pin.x - p.x, pin.y - p.y) <= 7);
      if (pin) select(pin.id);
    }
    drag = null;
  });
  canvas.addEventListener('lostpointercapture', () => { drag = null; });
  canvas.addEventListener('keydown', e => {
    const delta = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (!delta) return;
    e.preventDefault();
    centre({ x: focus.x + delta[0] * size, z: focus.z + delta[1] * size }, selected);
  });
  return { centre, zoom };
}
