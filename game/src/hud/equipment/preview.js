// The big character preview of the wardrobe: a live 3D voxel character (src/scene/wardrobe-view.js) on a pedestal that fills its
// box; it idles, wears the aura item's aura, shows the appearance it is given, and glides to the direction it is given (the pips,
// the arrow keys) or turns freely when dragged. Voxel only: where WebGL or the character is not available the preview is an inert
// box that says so (no 2D drawing), with the same interface.
//   createPreview({ player, appearance, reduced, loadout, dir }) -> { canvas, set({ appearance, loadout, dir }), get dir,
//     setScale(n), redraw(), start(), destroy(), get ok }
//   canvas is the element to put in the box (a <canvas>, or the notice when the 3D view cannot be built).
import { createCharacterView } from '../../scene/wardrobe-view.js';

// The box the wardrobe lays out for the preview, in the old pixel-grid units; the wardrobe uses them to size the box's contents.
export const CELLS_W = 62;
export const CELLS_H = 78;

export function createPreview(opts = {}) {
  try { return createPreview3d(opts); } catch (err) {
    console.warn('ranked-game: the 3D wardrobe preview is not available', err);
    return createInert(opts);
  }
}

function createPreview3d({ player, appearance, reduced = false, loadout = {}, dir = 'S' } = {}) {
  const view = createCharacterView({ player, appearance, loadout, dir, reduced });
  const canvas = view.canvas;
  // The view fills its box (the stage box of the wardrobe) once it is in the page; setScale(n) only matters before that.
  const setScale = (n) => {
    const box = canvas.parentElement, bw = box?.clientWidth ?? 0, bh = box?.clientHeight ?? 0;
    const w = bw > 8 && bh > 8 ? bw : CELLS_W * n, h = bw > 8 && bh > 8 ? bh : CELLS_H * n;
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`; view.resize(w, h);
  };
  setScale(4);
  return {
    canvas, ok: true,
    set: (next) => view.set(next),
    get dir() { return view.dir; },
    setScale,
    redraw: () => view.draw(),
    start: () => view.start(),
    destroy: () => view.destroy(),
  };
}

function createInert({ dir = 'S' } = {}) {
  const canvas = Object.assign(document.createElement('p'), { className: 'wd-nogl', textContent: 'The 3D preview needs WebGL, which this browser does not offer.' });
  let d = dir;
  return { canvas, ok: false, set(next = {}) { if (next.dir) d = next.dir; }, get dir() { return d; }, setScale() {}, redraw() {}, start() {}, destroy() {} };
}
