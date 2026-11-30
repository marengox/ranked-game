// Framing the stage between the HUD panels (src/scene/logic.js): pure maths, no three.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanInsets, freeRect, uBox, fitFrame, viewWindow, lerpFrame, lighten } from '../src/scene/logic.js';

test('freeRect: the canvas minus the insets, a margin and room for name tags', () => {
  const f = freeRect({ left: 100, right: 300, top: 60, bottom: 120 }, 1280, 720, { margin: 10, padTop: 30 });
  assert.deepEqual([f.x0, f.x1, f.y0, f.y1], [110, 970, 100, 590]);
  assert.equal(f.cx, 540); assert.equal(f.cy, 345);
  assert.deepEqual(cleanInsets({ left: -5, right: NaN, top: 'x', bottom: 20 }), { left: 0, right: 0, top: 0, bottom: 20 });
});

test('fitFrame centres the key points in the free rectangle and never zooms past the cap', () => {
  const free = freeRect({ left: 0, right: 280, top: 60, bottom: 110 }, 1280, 720, { margin: 10 });
  const box = { x0: -0.7, x1: 0.5, y0: -0.4, y1: 0.5 };
  const fr = fitFrame(box, free, Infinity);
  // the box maps onto the free rectangle: its centre lands on the rectangle's centre, and one side touches
  const screenX = (u) => fr.axisX + u * fr.k, screenY = (u) => fr.axisY - u * fr.k;
  assert.ok(Math.abs((screenX(box.x0) + screenX(box.x1)) / 2 - free.cx) < 1e-6);
  assert.ok(Math.abs((screenY(box.y0) + screenY(box.y1)) / 2 - free.cy) < 1e-6);
  assert.ok(screenX(box.x0) >= free.x0 - 1e-6 && screenX(box.x1) <= free.x1 + 1e-6 && screenY(box.y1) >= free.y0 - 1e-6 && screenY(box.y0) <= free.y1 + 1e-6);
  assert.equal(fitFrame(box, free, 100).k, 100);
});

test('viewWindow turns a framing into camera.setViewOffset arguments (the axis lands where asked)', () => {
  const fr = { k: 400, axisX: 500, axisY: 300 };
  const w = viewWindow(fr, 1280, 720);
  assert.equal(w.fullH, 800); assert.equal(w.fullW, 800 * 1280 / 720);
  // the centre of the full frame (the camera axis) sits at (fullW/2 - offX, fullH/2 - offY) in canvas px
  assert.ok(Math.abs(w.fullW / 2 - w.offX - 500) < 1e-9 && Math.abs(w.fullH / 2 - w.offY - 300) < 1e-9);
  assert.deepEqual([w.w, w.h], [1280, 720]);
});

test('lerpFrame blends two framings', () => {
  const m = lerpFrame({ k: 100, axisX: 0, axisY: 10 }, { k: 200, axisX: 100, axisY: 30 }, 0.5);
  assert.deepEqual(m, { k: 150, axisX: 50, axisY: 20 });
  assert.deepEqual(uBox([{ x: 1, y: 2 }, { x: -1, y: 5 }]), { x0: -1, x1: 1, y0: 2, y1: 5 });
});

test('lighten mixes toward white', () => {
  assert.equal(lighten('#000000', 0.5), '#808080');
  assert.equal(lighten('#ff0000', 1), '#ffffff');
});
