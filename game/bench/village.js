import '../src/fonts/fonts.css';
import '../src/hud/hud.css';
import '../src/hud/themes/meadow.css';
import { syncPlayers } from '../src/game/world.js';
import { openVillage } from '../src/village/index.js';
import { createReplay } from './replay.js';
import { createSample } from './sample.js';

const summary = document.querySelector('#summary');
const container = document.querySelector('#stage');
const fit = () => container.style.setProperty('--fit', Math.min(innerWidth / 1600, innerHeight / 900));
fit();
window.addEventListener('resize', fit);

function publish(status, text, result) {
  summary.textContent = text;
  document.querySelector('#result').textContent = JSON.stringify(result, null, 2);
  document.querySelector('details').hidden = false;
  document.body.dataset.status = status;
}

function finish(result) {
  const { mode, width, height, render, frames, elapsedMs, activeMs, intervalMs, issues } = result;
  const range = ({ min, max }) => min === max ? min : `${min}–${max}`;
  const times = ms => [ms.p50, ms.p95, ms.p99, ms.max].map(v => v.toFixed(2)).join(' / ');
  publish('complete', [
    `${mode} · ${width}×${height} · ${(elapsedMs / 1000).toFixed(2)} s · ${frames} RAF intervals`,
    `${result.fps.toFixed(2)} RAF/s · ${result.overBudget} over 8⅓ ms · ${result.estimatedMissedSlots} est. lost slots`,
    `ms p50 / p95 / p99 / max`,
    `Interval  ${times(intervalMs)}`,
    `Active    ${times(activeMs)}`,
    `Actors ${range(render.total)} (rigs ${range(render.detailed)}, instanced ${range(render.instanced)})`,
    `Calls ${range(render.calls)} · triangles ${range(render.triangles)} · walked ${result.distance.toFixed(1)} cells`,
    result.gpu,
    ...issues.map(issue => `Invalid trial: ${issue}`),
  ].join('\n'), result);
}

async function run() {
  if (!import.meta.env.DEV) throw new Error('Use the local Vite dev server.');
  const params = new URLSearchParams(location.search);
  const mode = params.get('mode') ?? 'roam';
  const seconds = Number(params.get('seconds') ?? 120);
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 600) throw new Error('Use seconds=1…600.');
  const setup = performance.now();
  const { village, peersAt, begin } = createReplay(mode);
  syncPlayers(village.players);
  const issues = new Set();
  const interrupt = () => issues.add('focus lost, page hidden or input interrupted');
  if (document.hidden) interrupt();
  document.addEventListener('visibilitychange', interrupt);
  window.addEventListener('blur', interrupt);

  // Queue a marker before openVillage queues draw, then the observer after it.
  // Both RAF chains reschedule in order, without replacing RAF or renderer code.
  let marker, done = false;
  function before() {
    if (done) return;
    requestAnimationFrame(before);
    marker = performance.now();
  }
  requestAnimationFrame(before);
  const view = openVillage({ ...village, container, onEnter: interrupt, onExit: interrupt });
  const initial = peersAt(0);
  view.setPeers(initial);
  await view.ready;
  const startupMs = performance.now() - setup;
  const canvas = container.querySelector('.village-canvas');
  const gl = canvas.getContext('webgl2');
  const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
  if (width !== 1600 || height !== 900) throw new Error(`Drawing buffer ${width}×${height}, expected 1600×900.`);
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  canvas.addEventListener('webglcontextlost', () => issues.add('WebGL context lost'));
  const drive = begin(canvas);
  const warmupMs = 10000, durationMs = seconds * 1000, snapshotMs = 150;
  const sample = createSample({ warmupMs, durationMs });
  document.body.dataset.status = 'warming';
  summary.textContent = `${mode} · warming up 10 s, then measuring ${seconds} s`;
  let first, packet = 0, warming = true;
  function after(now) {
    const active = performance.now() - marker;
    first ??= now;
    const time = now - first;
    const pose = view.state();
    if (!done) {
      if (warming && time >= warmupMs) {
        warming = false;
        document.body.dataset.status = 'sampling';
        summary.textContent = `${mode} · measuring ${seconds} s`;
      }
      const result = sample(now, active, view.stats(), pose);
      if (result) {
        done = true;
        const expected = initial.length + 1;
        const { total, local, calls } = result.render;
        if (total.min !== expected || total.max !== expected || local.min !== 1 || local.max !== 1) issues.add('actor count mismatch');
        if (result.staleFrames !== 0 || !(calls.min > 0)) issues.add('render not confirmed on every RAF');
        if (result.walkingFrames < result.frames * 0.95) issues.add('walk interrupted');
        if (width !== gl.drawingBufferWidth || height !== gl.drawingBufferHeight) issues.add('drawing buffer changed');
        finish({
          mode, seed: 'demo', homes: village.district.homes.length, sky: village.sky,
          expected, snapshotMs, width, height, devicePixelRatio, gpu, browser: navigator.userAgent,
          startupMs, ...result, issues: [...issues],
        });
      }
    }

    // Keep both the real loop and the replay moving after the result is frozen.
    if (time >= 1000) drive(pose); // let the camera face north before the first step
    const next = Math.floor(time / snapshotMs);
    if (next > packet) {
      packet = next;
      view.setPeers(peersAt(packet * snapshotMs));
    }
    requestAnimationFrame(after);
  }
  requestAnimationFrame(after);
}

function fail(error) {
  const message = error?.message ?? String(error);
  publish('error', message, { error: message });
}
window.addEventListener('error', event => fail(event.error ?? event.message));
run().catch(fail);
