// Interaction check: hovering items in the Collection never moves the grid (docs/ranked-game.md, next to check.sh). Real mouse
// moves and wheel scrolls over CDP; fails when hovering changes the size of the collection pane.
//   node scripts/collection-hover-check.mjs <chrome-headless-shell> 'http://localhost:5173/?fixture=1&quiet=1' [picture.png]
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
const [chrome, url, shot = ''] = process.argv.slice(2); // shot: a PNG path for a picture with a tile hovered
const port = 9300 + Math.floor(Math.random() * 500);
const proc = spawn(chrome, ['--user-data-dir=' + mkdtempSync(tmpdir() + '/cdp-'), '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--no-first-run', '--window-size=1440,900', '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map();
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
const move = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
const frames = () => evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
const paneH = () => evaluate('Math.round(document.querySelector(".wd-pane").getBoundingClientRect().height * 10) / 10');
try {
  let target;
  for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch('http://127.0.0.1:' + port + '/json')).json()).find((t) => t.type === 'page'); } catch {} }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(d.error.message)) : p.res(d.result); } });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url });
  for (let i = 0; i < 60; i++) { await sleep(500); if (await evaluate('Boolean(document.querySelector(".h-card"))')) break; }
  await sleep(1500);
  // click a selector once it is there (the panel and the wardrobe open asynchronously)
  const clickWhen = async (sel) => { for (let i = 0; i < 40; i++) { if (await evaluate(`Boolean(document.querySelector('${sel}'))`)) { await evaluate(`document.querySelector('${sel}').click()`); return; } await sleep(250); } throw new Error('never appeared: ' + sel); };
  await clickWhen('.h-card.me, .h-card'); await sleep(500);
  await clickWhen('.eq-open'); await sleep(1000);
  await clickWhen('[data-view=collection]'); await sleep(800);
  // the tiles wholly inside the scrolled grid's visible area (the rest are scrolled out of view, so no pointer can be on them)
  const tiles = await evaluate('(() => { const v = document.querySelector(".wd-coll").getBoundingClientRect(); return [...document.querySelectorAll(".wd-t")].map((t) => t.getBoundingClientRect()).map((b, i) => [b, i]).filter(([b]) => b.top >= v.top && b.bottom <= v.bottom - 20).slice(0, 24).map(([b, i]) => [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2), document.querySelectorAll(".wd-t")[i].dataset.item]); })()');
  const heights = new Set(); let moved = 0;
  heights.add(await paneH());
  for (const [x, y, item] of tiles) {
    await move(x, y); await frames();
    heights.add(await paneH());
    const under = await evaluate(`document.elementFromPoint(${x}, ${y})?.closest('.wd-t')?.dataset.item ?? null`);
    if (under !== item) moved += 1;
  }
  if (shot) { await move(tiles[0][0], tiles[0][1]); await frames(); writeFileSync(shot, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); }
  // scroll with the pointer resting on the grid: the tile under it changes, and so may the details
  const [sx, sy] = tiles[Math.min(5, tiles.length - 1)];
  await move(sx, sy); await frames();
  for (let i = 0; i < 12; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: sx, y: sy, deltaX: 0, deltaY: 60 }); await frames(); heights.add(await paneH()); }
  const red = heights.size > 1 || moved > 0;
  console.log('tiles hovered', tiles.length, '| distinct pane heights', JSON.stringify([...heights]), '| tiles that moved out from under the pointer', moved);
  console.log(red ? 'RED' : 'GREEN'); process.exitCode = red ? 1 : 0;
} catch (e) { console.log('LOOP ERROR', e.message); process.exitCode = 2; } finally { ws?.close(); proc.kill('SIGKILL'); }