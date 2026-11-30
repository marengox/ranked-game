// The sky seen through a home's windows: a small pixel-art canvas (hand-drawn in code: gradient bands, hills, a sun or a moon, stars, clouds, rain
// streaks, snow, fog, thunder flashes) used as one shared texture by every window pane. The look comes from sky-look.js. Under reduced motion
// the picture is still (no drift, no falling, no twinkle, no flashes). OWNER: home-fixes.
//
//   const sky = createSkyView({ THREE, reducedMotion })
//   sky.material   MeshBasicMaterial with the texture (unlit: the sky does not take the room's lamps)
//   sky.set(look)  the look to paint (sky-look.js); repaints on the next update
//   sky.update(dt, t) -> flash 0..1   call every frame; repaints at about 12 frames a second while something moves, else only when the look changes
//   sky.paint(look, t) paints now (tests / first frame)   sky.dispose()
import { mixColor } from './sky-look.js';

const W = 64, H = 64;
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const rgba = (c, a) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
// a stable pseudo-random number for a seed (so streaks, flakes and stars keep their places from frame to frame)
const rnd = (i, salt = 0) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };

const STARS = Array.from({ length: 34 }, (_, i) => ({ x: Math.floor(rnd(i, 1) * W), y: Math.floor(rnd(i, 2) * H * 0.62), big: rnd(i, 3) > 0.82, ph: rnd(i, 4) * 6.28 }));
const CLOUDS = Array.from({ length: 7 }, (_, i) => ({ x: rnd(i, 5) * W, y: 5 + rnd(i, 6) * 26, w: 11 + rnd(i, 7) * 12, speed: 0.6 + rnd(i, 8) * 1.1 }));

export function createSkyView({ THREE, reducedMotion = false }) {
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter; texture.minFilter = THREE.NearestFilter; texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, fog: false });
  let look = null, dirty = true, since = 1, flash = 0, flashAt = 4 + Math.random() * 6, flashLeft = 0;

  function paint(l, t = 0) {
    const night = l.night, day = 1 - night;
    g.clearRect(0, 0, W, H);
    // gradient in 4-row bands, like a pixel-art sky
    for (let y = 0; y < H; y += 4) { g.fillStyle = hex(mixColor(l.top, l.horizon, Math.pow((y + 2) / H, 1.15))); g.fillRect(0, y, W, 4); }
    // stars
    if (l.stars > 0.02) for (const s of STARS) {
      const tw = reducedMotion ? 0.85 : 0.65 + 0.35 * Math.sin(t * 1.7 + s.ph);
      g.fillStyle = rgba(0xf4f4ff, l.stars * tw);
      g.fillRect(s.x, s.y, 1, 1);
      if (s.big) { g.fillStyle = rgba(0xf4f4ff, l.stars * tw * 0.5); g.fillRect(s.x - 1, s.y, 3, 1); g.fillRect(s.x, s.y - 1, 1, 3); }
    }
    // the sun, or the moon (a pale disc with a bite taken out)
    const cx = Math.round(l.discAt[0] * W), cy = Math.round(l.discAt[1] * H);
    const disc = (r, color, a) => { g.fillStyle = rgba(color, a); for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.5) g.fillRect(cx + x, cy + y, 1, 1); };
    const sunA = l.disc * (1 - l.moon), moonA = l.disc * l.moon;
    if (sunA > 0.02) { disc(8, mixColor(l.horizon, 0xfff0c0, 0.5), sunA * 0.22); disc(5, 0xffe9a8, sunA * 0.95); disc(3, 0xfffbe6, sunA); }
    if (moonA > 0.02) { disc(8, 0xb8c4ff, moonA * 0.12); disc(4, 0xe8ecff, moonA); g.fillStyle = hex(mixColor(l.top, l.horizon, cy / H)); g.globalAlpha = moonA; for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if ((x - 2) * (x - 2) + (y - 1) * (y - 1) <= 14) g.fillRect(cx + x, cy + y, 1, 1); g.globalAlpha = 1; }
    // distant hills: a dark ridge that sits further back (paler) in fog and daylight
    const ridge = mixColor(mixColor(0x0d1226, 0x6f94a4, day), l.horizon, 0.25 + l.fog * 0.5 + l.cover * 0.2);
    for (let x = 0; x < W; x++) {
      const h = Math.round(46 + 3.2 * Math.sin(x * 0.17 + 0.6) + 2.1 * Math.sin(x * 0.07 + 1.9));
      g.fillStyle = hex(ridge); g.fillRect(x, h, 1, H - h);
      g.fillStyle = hex(mixColor(ridge, l.horizon, 0.35)); g.fillRect(x, h, 1, 1);
    }
    const near = mixColor(mixColor(0x090d1a, 0x5d8290, day), l.horizon, 0.1 + l.fog * 0.45 + l.cover * 0.15);
    for (let x = 0; x < W; x++) { const h = Math.round(54 + 2.6 * Math.sin(x * 0.23 + 3.1) + 1.8 * Math.sin(x * 0.09)); g.fillStyle = hex(near); g.fillRect(x, h, 1, H - h); }
    // clouds: a few puffs always (more when overcast), drifting; heavy cover is a grey ceiling with a ragged lower edge
    const lit = mixColor(0x3a4060, 0xffffff, day), shade = mixColor(0x232842, 0xc6d3e2, day);
    const tintTwilight = (c) => mixColor(c, l.horizon, l.twilight * 0.5);
    const puffs = Math.round(2 + l.cover * 5);
    for (let i = 0; i < puffs; i++) {
      const c = CLOUDS[i], x = ((c.x + (reducedMotion ? 0 : t * c.speed * 1.2)) % (W + 24)) - 12, w = Math.round(c.w * (1 + l.cover * 0.5)), y = Math.round(c.y + l.cover * 4);
      const a = 0.55 + 0.4 * Math.max(l.cover, 0.4);
      g.fillStyle = rgba(tintTwilight(shade), a); g.fillRect(Math.round(x), y + 2, w, 3); g.fillRect(Math.round(x) + 2, y + 4, w - 4, 2);
      g.fillStyle = rgba(tintTwilight(lit), a); g.fillRect(Math.round(x) + 2, y, w - 5, 3); g.fillRect(Math.round(x) + Math.round(w * 0.3), y - 2, Math.round(w * 0.4), 3);
    }
    if (l.cover > 0.45) {
      const c = mixColor(grey(night), 0xffffff, 0.08 * day), a = Math.min(0.92, (l.cover - 0.35) * 1.6);
      g.fillStyle = rgba(c, a);
      for (let x = 0; x < W; x++) g.fillRect(x, 0, 1, Math.round(14 + l.cover * 16 + 4 * Math.sin(x * 0.31 + 1) + 3 * Math.sin(x * 0.13)));
    }
    // fog: a pale veil, thicker towards the ground
    if (l.fog > 0.02) for (let y = 0; y < H; y += 4) { g.fillStyle = rgba(mixColor(l.horizon, mixColor(0x30364a, 0xe8eef2, day), 0.7), l.fog * (0.35 + 0.5 * (y / H))); g.fillRect(0, y, W, 4); }
    // rain: slanted streaks that fall (still, in the same places, under reduced motion)
    if (l.rain > 0.02) {
      const n = Math.round(10 + l.rain * 46);
      for (let i = 0; i < n; i++) {
        const speed = 70 + rnd(i, 11) * 40, x = rnd(i, 9) * W, y = ((rnd(i, 10) * H + (reducedMotion ? 0 : t * speed)) % (H + 8)) - 4, len = 3 + Math.floor(rnd(i, 12) * 3);
        g.fillStyle = rgba(mixColor(0xb9cde6, 0xffffff, day * 0.4), 0.55 + 0.3 * rnd(i, 13));
        for (let k = 0; k < len; k++) g.fillRect(Math.round(x - k * 0.5), Math.round(y + k), 1, 1);
      }
    }
    // snow: flakes sinking and swaying
    if (l.snow > 0.02) {
      const n = Math.round(12 + l.snow * 52);
      for (let i = 0; i < n; i++) {
        const speed = 7 + rnd(i, 21) * 11, sway = reducedMotion ? 0 : Math.sin(t * (0.8 + rnd(i, 22)) + i) * 2.2;
        const x = rnd(i, 19) * W + sway, y = ((rnd(i, 20) * H + (reducedMotion ? 0 : t * speed)) % (H + 4)) - 2, big = rnd(i, 23) > 0.85;
        g.fillStyle = rgba(0xffffff, 0.75 + 0.25 * rnd(i, 24));
        g.fillRect(Math.round(x), Math.round(y), big ? 2 : 1, big ? 2 : 1);
      }
    }
    if (flash > 0.02) { g.fillStyle = rgba(0xf2f4ff, flash * 0.85); g.fillRect(0, 0, W, H); }
    texture.needsUpdate = true;
  }
  const grey = (night) => mixColor(0x1c2030, 0xa7b1be, 1 - night);

  return {
    material, texture, canvas,
    set(next) { look = next; dirty = true; },
    paint,
    // Returns the thunder flash (0..1) so the room's light can follow it.
    update(dt, t) {
      if (!look) return 0;
      let moving = false;
      if (!reducedMotion && look.storm > 0.3) {
        flashAt -= dt;
        if (flashAt <= 0) { flashLeft = 0.18; flashAt = 5 + Math.random() * 9; }
        if (flashLeft > 0) { flashLeft -= dt; flash = flashLeft > 0.1 ? 1 : flashLeft > 0.05 ? 0.2 : 0.7; moving = true; } else if (flash) { flash = 0; moving = true; }
      } else if (flash) { flash = 0; dirty = true; }
      since += dt;
      const animated = !reducedMotion && (look.rain > 0.02 || look.snow > 0.02 || look.stars > 0.1 || look.cover > 0.02 || look.disc > 0.02);
      if (dirty || moving || (animated && since > 1 / 12)) { paint(look, t); dirty = false; since = 0; }
      return flash;
    },
    dispose() { texture.dispose(); material.dispose(); },
  };
}
