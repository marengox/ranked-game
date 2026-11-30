// Interaction check: clicking a player zooms on that player (docs/ranked-game.md, next to check.sh). Headless Chrome over CDP,
// real clicks on the HUD cards; after each click the clicked hero must be the one nearest the middle of the free stage area.
//   node scripts/focus-check.mjs <chrome-headless-shell> 'http://localhost:5173/?fixture=1&quiet=1' [screenshot prefix]
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
const [chrome, url, shots = ''] = process.argv.slice(2);
const port = 9300 + Math.floor(Math.random() * 500);
const proc = spawn(chrome, ['--user-data-dir=' + mkdtempSync(tmpdir() + '/cdp-'), '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--no-first-run', '--window-size=1440,900', '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map();
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
try {
  let target;
  for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch('http://127.0.0.1:' + port + '/json')).json()).find((t) => t.type === 'page'); } catch {} }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(d.error.message)) : p.res(d.result); } });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url });
  for (let i = 0; i < 60; i++) { await sleep(500); if (await evaluate('Boolean(window.__ranked?.scene && document.querySelector(".h-card"))')) break; }
  await sleep(2500);
  const ids = await evaluate('[...document.querySelectorAll(".h-card")].map((c) => c.dataset.id)');
  let red = 0;
  for (const want of ids) {
    await evaluate(`document.querySelector('.h-card[data-id="${want}"]').click()`);
    await sleep(4000);
    const r = await evaluate(`(() => {
      const { scene } = window.__ranked, cv = document.querySelector('canvas').getBoundingClientRect();
      // the side panels: the ones across the stage's middle line (the bottom cards and the top bar are not)
      const panels = [...document.querySelectorAll('.box')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect()).filter((b) => b.top < cv.top + cv.height / 2 && b.bottom > cv.top + cv.height / 2);
      const left = Math.max(cv.left, ...panels.filter((b) => b.right < cv.width / 2).map((b) => b.right));
      const right = Math.min(cv.right, ...panels.filter((b) => b.left > cv.width / 2).map((b) => b.left));
      const mid = { x: (left + right) / 2, y: cv.top + cv.height / 2 };
      const ids = [...document.querySelectorAll('.h-card')].map((c) => c.dataset.id);
      const at = Object.fromEntries(ids.map((id) => [id, scene.anchor({ kind: 'player', id, part: 'head' })]));
      const near = ids.map((id) => [id, Math.hypot(at[id].x - mid.x, (at[id].y - mid.y) * 0.5)]).sort((a, b) => a[1] - b[1]);
      const off = Math.round(Math.abs(at['${want}'].x - mid.x)); // how far the clicked hero is from the middle, px
      return { off, mid: { x: Math.round(mid.x), y: Math.round(mid.y) }, at: Object.fromEntries(Object.entries(at).map(([k, v]) => [k, [Math.round(v.x), Math.round(v.y)]])), nearest: near[0][0], tags: [...document.querySelectorAll('.h-tag')].filter((t) => !t.hidden).map((t) => { const b = t.getBoundingClientRect(); return [t.dataset.id, Math.round(b.x + b.width / 2), Math.round(b.bottom)]; }) };
    })()`);
    const ok = r.nearest === want && r.off <= 80; // centred: the nearest hero to the middle, and within 80 px of it
    if (!ok) red += 1;
    console.log('clicked', want, '-> nearest the middle:', r.nearest, '| off centre', r.off, 'px', ok ? 'ok' : 'WRONG');
    if (shots) { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(shots + '-' + want + '.png', Buffer.from(s.data, 'base64')); }
    await evaluate('window.__ranked.select(null)'); await sleep(1500);
  }
  console.log(red ? 'RED' : 'GREEN'); process.exitCode = red ? 1 : 0;
} catch (e) { console.log('LOOP ERROR', e.message); process.exitCode = 2; } finally { ws?.close(); proc.kill('SIGKILL'); }