// Browser regression: node game/scripts/rule-turn-check.mjs <chrome-headless-shell> "http://localhost:5174/play/?fixture=1&quiet=1"
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
const [chrome, url] = process.argv.slice(2);
const profile = mkdtempSync(join(tmpdir(), 'ranked-rules-'));
const proc = spawn(chrome, ['--user-data-dir='+profile, '--remote-debugging-pipe', '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader', '--hide-scrollbars', '--no-first-run', '--window-size=1440,900', 'about:blank'],
  {stdio:['ignore','ignore','ignore','pipe','pipe']});
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const exited = once(proc, 'exit');
const pending = new Map();
let sessionId, id = 0, buffer = '';
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const seq = ++id; pending.set(seq, {resolve, reject});
    proc.stdio[3].write(JSON.stringify({id:seq, sessionId, method, params})+'\0');
  });
}
proc.stdio[4].setEncoding('utf8');
proc.stdio[4].on('data', chunk => {
  buffer += chunk;
  for (let end; (end=buffer.indexOf('\0')) >= 0;) {
    const msg=JSON.parse(buffer.slice(0,end)); buffer=buffer.slice(end+1);
    const p=pending.get(msg.id);
    if (p) { pending.delete(msg.id); msg.error ? p.reject(Error(msg.error.message)) : p.resolve(msg.result); }
  }
});
exited.then(() => { for (const p of pending.values()) p.reject(Error('Chrome exited')); });
const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
const check = (ok, why) => { if (!ok) throw new Error(why); };
const waitFor = async (expr) => {
  for (let i = 0; i < 160; i++) { if (await evaluate(expr)) return; await sleep(100); }
  throw new Error('Timed out: ' + expr);
};
const clipShot = async (clip) => (await send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } })).data;
// Compare the printed image at handoff, allowing subpixel antialiasing from the 3D transform.
async function samePaper(a, b, label) {
  const delta = await evaluate(`(async () => {
    const sample = async (png) => {
      const img = await createImageBitmap(await (await fetch('data:image/png;base64,'+png)).blob());
      const canvas = document.createElement('canvas'); canvas.width=128; canvas.height=192;
      const ctx=canvas.getContext('2d'); ctx.drawImage(img,0,0,128,192);
      return ctx.getImageData(0,0,128,192).data;
    };
    const [a,b]=await Promise.all([${JSON.stringify(a)},${JSON.stringify(b)}].map(sample));
    let sum=0; for(let i=0;i<a.length;i++) sum+=Math.abs(a[i]-b[i]);
    return sum/a.length;
  })()`);
  check(delta < 2, label+' changed printed image (mean channel difference '+delta+')');
}
try {
  const {targetInfos} = await send('Target.getTargets');
  ({sessionId} = await send('Target.attachToTarget',{targetId:targetInfos.find(t=>t.type==='page').targetId,flatten:true}));
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url });
  await waitFor('document.querySelector(".h-info")');
  await evaluate('document.querySelector(".h-info").click()');
  await waitFor('document.querySelector(".rb-live")?.textContent');
  await evaluate(`document.querySelector('.rb-tab[title="How work is scored"]').click()`);
  await waitFor('document.querySelector(".rb-leaf").hidden');
  await evaluate('document.fonts.ready');
  const work = await evaluate('document.querySelector(".rb-l .rb-num").textContent');
  console.log('Opened Work at page', work);
  await evaluate(`window.seekRuleTurn = (progress) => {
    const leaf = document.querySelector('.rb-leaf');
    for (const a of leaf.getAnimations({ subtree:true })) {
      a.pause(); a.currentTime = progress * a.effect.getTiming().duration;
    }
    const r = leaf.getBoundingClientRect();
    return {x:Math.ceil(r.left + r.width*.15), y:Math.ceil(r.top + r.height*.3),
      width:Math.floor(r.width*.7), height:Math.floor(r.height*.4)};
  }`);
  for (const [dir, start, end] of [['next', +work, +work+2], ['prev', +work+2, +work]]) {
    const pageClip = (side) => evaluate(`(() => {
      const r=document.querySelector('.rb-'+ '${side}').getBoundingClientRect();
      return {x:Math.ceil(r.x)+10, y:Math.ceil(r.y)+10, width:Math.floor(r.width)-20, height:Math.floor(r.height)-20};
    })()`);
    const source = await pageClip(dir === 'next' ? 'r' : 'l'), dest = await pageClip(dir === 'next' ? 'l' : 'r');
    const initial = await clipShot(source);
    await evaluate(`document.querySelector('.rb-${dir}').click(); seekRuleTurn(0)`);
    await samePaper(initial, await clipShot(source), dir+' first frame');
    for (const t of [.01, .38, .55, .99]) {
      const clip = await evaluate(`seekRuleTurn(${t})`);
      check(clip.width > 4, 'no moving sheet');
      const before = await clipShot(clip);
      // Make both stationary pages conspicuous. Pixels well inside the turning sheet must not change.
      await evaluate(`window.marker = document.createElement('style');
        marker.textContent = '.rb-slot[data-slot] .rb-page::after{background:#ff00ff;border:none}';
        document.head.append(marker)`);
      const after = await clipShot(clip);
      await evaluate('marker.remove()');
      check(before === after, `${dir} ${t}: stationary page visible through sheet`);
    }
    await evaluate('seekRuleTurn(.999999)');
    const landing = await clipShot(dest);
    const movingNum = await evaluate(`document.querySelector('.rb-back .rb-num').textContent`);
    check(+movingNum === (dir === 'next' ? end : end+1), 'wrong landing page');
    // Finish the turn and verify the destination is shown without reverting to the starting spread.
    await evaluate(`document.querySelector('.rb-leaf').getAnimations().forEach(a=>a.finish())`);
    await waitFor('document.querySelector(".rb-leaf").hidden');
    check(+await evaluate('document.querySelector(".rb-l .rb-num").textContent') === end, 'wrong stationary page');
    await samePaper(landing, await clipShot(dest), dir+' landing');
    console.log(`${dir}: pages ${start}–${start+1} to ${end}–${end+1}; opaque at all four frames`);
  }
  const key = async key => {
    for (const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent',{type,key,code:key});
  };
  await evaluate(`document.querySelector('.rb-next').click(); seekRuleTurn(.38)`);
  await key('ArrowLeft'); // queued while the forward turn is paused
  await evaluate(`document.querySelector('.rb-leaf').getAnimations({subtree:true}).forEach(a=>a.play())`);
  await waitFor(`document.querySelector('.rb-leaf').hidden && document.querySelector('.rb-l .rb-num').textContent === '${work}'`);
  check(await evaluate('document.querySelector(".rb-tab[aria-current]").title') === 'How work is scored', 'wrong active chapter');
  await send('Emulation.setEmulatedMedia', { features:[{name:'prefers-reduced-motion',value:'reduce'}] });
  await key('ArrowRight');
  check(await evaluate(`document.querySelector('.rb-leaf').hidden && +document.querySelector('.rb-l .rb-num').textContent === ${+work+2}`), 'reduced motion did not switch directly');
  console.log('Queued keyboard turn, active chapter and reduced motion: OK');
} finally { proc.kill(); await exited; rmSync(profile,{recursive:true,force:true,maxRetries:3}); }
