// The Warden (June, Meadow route), voxel version: a hedge-and-stone knight with a lantern staff and a round shield; a
// flower in the helm's crest for each hero still to strike. States (heroes still to strike): 3 / 2 flowers in the crest
// (3 or 2 of orange, purple, white), 1 one flower left, the shield gouged and cracked, the lantern dim and leaves
// falling, the hedge shoulders gone bare, 0 kneeling over his planted sword, head bowed, shield and lantern on the ground,
// flowers growing from his armour and a spirit rising. Parts: legs, body, head, flowers, arms, shield, staff, lantern,
// flame, leaves/wisps. Same ramps as src/assets/bosses/warden.js. Facing +z, ground at y = 0, ~50 voxels (staff 57).
import { makeModel, Ell, Sup, Taper, Cyl, Box, both, rigFor, flashAll, lerp, smooth, easeOut, pulse, rng } from './lib/meadow.js';

const HERO = [['#ff9a4a', '#ffe27a'], ['#b99cff', '#ffd34d'], ['#ffffff', '#ffd34d']];
const CRACK = '#1a0e08', CRACK2 = '#2a3024';

// a line of single-voxel paint on a part's front surface: pts are [x, y] pairs joined with straight steps
function crackLine(P, pts, c = CRACK, depth = 0) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], len = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
    for (let s = 0; s <= len; s++) P.face(Math.round(lerp(ax, bx, s / len)), Math.round(lerp(ay, by, s / len)), c, depth);
  }
}

// ------------------------------------------------------------------ standing
function standing(n) {
  const m = makeModel(), hurt = n === 1;
  // legs: stone greaves and boots (roots, so the feet stay planted)
  for (const [name, sd] of [['legR', -1], ['legL', 1]]) {
    const x = sd * 5.6, P = m.part(name, { box: [x - 6, 0, -6, x + 6, 12, 10], pivot: [x, 11, 0], shade: 0.8 });
    P.fill('rock', Taper([x, 4, 0], [x, 11, 0], 3.7, 3.4));
    P.fill('rock2', Sup(x, 2, 1.8, 4.9, 2.2, 6.4, 3.5));
    P.stain('rock', Sup(x, 2.6, 5, 4, 1.2, 3.2, 3));
    P.fill('rock2', Sup(x, 7, 2.6, 3, 2.4, 1.8, 3));
  }
  // body: hedge skirt and a stone chest
  const body = m.part('body', { box: [-14, 6, -10, 14, 30, 10], pivot: [0, 14, 0], shade: 0.7 });
  body.fill('rock', Sup(0, 21, 0, 11, 7.2, 7.6, 4.5));
  body.stain('rock2', (x, y) => y < 16.4);                               // belt
  body.stain('rock2', Box(-1.6, 16, 4.5, 1.6, 28, 12));                  // breastplate ridge
  body.fill('hedge', both(Ell(0, 11, 0, 12.5, 3.9, 8.6), (x, y) => y < 14.6));
  body.fill('hedge2', Ell(-9, 8.6, 5, 3, 2.2, 2.6)); body.fill('hedge2', Ell(0, 8, 7.5, 3, 2.2, 2.6)); body.fill('hedge2', Ell(9, 8.6, 5, 3, 2.2, 2.6));
  if (hurt) { body.fill('rock2', Ell(0, 9.2, 8, 6, 2.2, 2.6)); body.fill('rock2', Ell(-9, 11, 4, 2.6, 2.2, 3)); }
  body.stain('hedge2', Ell(-8, 24, 6.5, 2.2, 1.4, 2)); body.stain('hedge2', Ell(7.5, 19.5, 6.8, 1.8, 1.2, 2));
  body.flower(0, 21.6, 7.4, '#ffc4dc', '#ffd34d', 1.8);
  body.paint([[-6, 24, 8, '#8ede5e'], [-5, 24, 8, '#58b43e'], [5, 26, 7, '#8ede5e'], [6, 18, 8, '#58b43e']]);
  if (hurt) { crackLine(body, [[-6, 27], [-4, 24], [-6, 21], [-3, 18], [-4, 16]], CRACK2); crackLine(body, [[5, 27], [6, 24], [4, 21]], CRACK2); }

  // head: a bucket helm with a visor, hedge crest and ear tufts
  const head = m.part('head', { box: [-15, 27, -11, 15, 46, 12], pivot: [0, 29, 0], parent: 'body', shade: 0.75 });
  head.fill('rock', Sup(0, 35.5, 0.5, 11.5, 8.6, 9.6, 3.5));
  head.stain('rock2', (x, y) => y < 31);                                 // neck guard
  head.stain('rock2', Box(-1.2, 38, 4, 1.2, 46, 14));                    // helm ridge
  head.stain('dark', Box(-8.9, 33.4, 6, 8.9, 37.4, 14));                 // visor
  for (const x of [-6, -5, 4, 5]) { head.face(x, 35, '#ffe27a'); head.face(x, 34, '#ffe27a'); }
  head.fill('hedge', both(Ell(0, 42, 0.5, 9.5, 5, 8), (x, y) => y > 41.6));
  head.fill('hedge2', Ell(-4, 44, 3, 3, 1.4, 2.4)); head.fill('hedge2', Ell(5, 43.6, -1, 3, 1.4, 2.4));
  head.fill('hedge', Ell(-12, 35, 0.5, 2.7, 3.6, 3.2)); head.fill('hedge', Ell(12, 35, 0.5, 2.7, 3.6, 3.2));
  head.fill('hedge2', Ell(-12.6, 36.5, 1.5, 1.2, 1.5, 1.4)); head.fill('hedge2', Ell(12.6, 36.5, 1.5, 1.2, 1.5, 1.4));
  if (hurt) { crackLine(head, [[4, 44], [5, 41], [4, 38], [6, 36]], CRACK2); head.carve(Ell(10, 31, 7, 2, 1.6, 2)); }
  // a flower in the crest for each hero still to strike
  [-6, 0, 6].forEach((x, i) => {
    if (i >= n) return;
    const by = i === 1 ? 46 : 45, F = m.part(`fl${i}`, { box: [x - 4, by - 1, -3, x + 4, by + 9, 5], pivot: [x, by, 0.5], parent: 'head', shade: 0 });
    for (let k = 0; k < 4; k++) F.put(x, by + k, 0.5, k > 2 ? '#8ede5e' : '#58b43e');
    F.flower(x, by + 5.2, 0.8, HERO[i][0], HERO[i][1], 2.4);
  });

  // right arm (his right, -x): hedge pauldron, stone arm, round shield
  const armR = m.part('armR', { box: [-22, 12, -6, -6, 34, 10], pivot: [-13.5, 26, 0], parent: 'body', shade: 0.75 });
  armR.fill(hurt ? 'rock2' : 'hedge', Ell(-13.7, 27, 0, 6.3, 5, 5.8));
  if (!hurt) armR.fill('hedge2', Ell(-15.2, 29.4, 0.5, 3, 2.3, 2.8)); else armR.paint([[-15, 31, 1, '#58b43e'], [-12, 32, -1, '#8ede5e']]);
  armR.fill('rock2', Taper([-14.5, 24, 1], [-17, 18, 5], 3.1, 2.8));
  const sh = m.part('shield', { box: [-27, 5, 4, -7, 36, 15], pivot: [-17, 20, 8], parent: 'armR', shade: 0.7 });
  const SX = -17, SY = 20, shn = (x, y) => Math.hypot((x - SX) / 7.9, (y - SY) / 12.6);
  const top = (x, y) => 11.6 - 2.6 * shn(x, y) ** 2;
  sh.fill('wood', (x, y, z) => shn(x, y) <= 1 && z >= 7 && z < 9);
  sh.fill('rock', (x, y, z) => shn(x, y) <= 1 && shn(x, y) > 0.78 && z >= 9 && z < top(x, y));
  sh.fill('hedge', (x, y, z) => shn(x, y) <= 0.78 && shn(x, y) > 0.56 && z >= 9 && z < top(x, y) - 0.4);
  sh.fill('wood', (x, y, z) => shn(x, y) <= 0.56 && z >= 9 && z < top(x, y) - 0.8);
  sh.fill('brass', Ell(SX, SY, 10.6, 3.3, 3.6, 1.6));
  sh.stain('wood', Ell(SX, SY, 10, 2.2, 2.4, 3)); sh.paint([[SX - 1, SY + 1, 11, '#fff2a8'], [SX, SY + 1, 11, '#fff2a8']]);
  if (hurt) {                                                           // gouged and cracked
    sh.carve(Ell(SX - 6.5, SY + 9, 9.5, 5, 6.5, 5)); sh.carve(Ell(SX + 3.5, SY - 11, 9.5, 3, 3, 5)); sh.carve(Ell(SX + 6, SY + 3, 9.5, 1.6, 2.4, 5));
    crackLine(sh, [[SX - 1, SY + 9], [SX - 3, SY + 5], [SX - 1, SY + 2], [SX - 4, SY - 2], [SX - 2, SY - 6]], CRACK);
    crackLine(sh, [[SX - 3, SY + 5], [SX + 2, SY + 6]], CRACK);
  }

  // left arm (+x): hedge pauldron, stone arm gripping the lantern staff
  const armL = m.part('armL', { box: [6, 12, -6, 22, 34, 12], pivot: [13.5, 26, 0], parent: 'body', shade: 0.75 });
  armL.fill(hurt ? 'rock2' : 'hedge', Ell(13.7, 27, 0, 6.3, 5, 5.8));
  if (!hurt) armL.fill('hedge2', Ell(15.2, 29.4, 0.5, 3, 2.3, 2.8)); else armL.paint([[15, 31, 1, '#58b43e'], [12, 32, 2, '#8ede5e']]);
  armL.fill('rock2', Taper([14.5, 24, 1], [16, 19.5, 6], 3, 2.8));
  armL.fill('rock', Ell(16, 18.5, 6.5, 3.2, 3.2, 3.2));
  const staff = m.part('staff', { box: [12, 0, 2, 20, 47, 11], pivot: [16, 18.5, 6.5], parent: 'armL', shade: 0.6 });
  staff.fill('wood', Cyl('y', 16, 6.5, 1.4, 0, 46));
  staff.fill('brass', Box(14.2, 24.4, 5, 17.8, 26, 8));
  const lan = m.part('lantern', { box: [10, 44, 1, 22, 59, 12], pivot: [16, 46, 6.5], parent: 'staff', shade: 0.3 });
  lan.fill('iron', Box(11.8, 44.4, 3, 20.2, 46.4, 10)); lan.fill('iron', Box(11.8, 53.4, 3, 20.2, 55.6, 10)); lan.fill('iron', Box(13.2, 55.6, 4.4, 18.8, 57, 8.6));
  for (const [cx, cz] of [[11.8, 3], [18.6, 3], [11.8, 8.6], [18.6, 8.6]]) lan.fill('iron', Box(cx, 46.4, cz, cx + 1.4, 53.4, cz + 1.4));
  lan.fill(hurt ? 'lampd' : 'lamp', Box(13.2, 46.4, 4.4, 18.8, 53.4, 8.6));
  if (hurt) lan.paint([[13, 51, 8, CRACK], [14, 50, 8, CRACK], [17, 48, 8, CRACK], [18, 53, 8, '#1a1008']]);
  if (!hurt) { const fl = m.part('flame', { box: [13, 46, 4, 19, 53, 9], pivot: [16, 47, 6.5], parent: 'lantern', shade: 0 }); fl.fill('#ffd460', Ell(16, 49.4, 6.5, 1.9, 2.6, 1.9)); fl.fill('#fff8d0', Ell(16, 49, 6.5, 1, 1.6, 1)); fl.put(16, 52, 6, '#ffd460'); }
  else { const fl = m.part('flame', { box: [13, 46, 4, 19, 53, 9], pivot: [16, 47, 6.5], parent: 'lantern', shade: 0 }); fl.fill('#c88028', Ell(16, 47.8, 6.5, 1.2, 1.1, 1.2)); fl.put(16, 48, 6, '#e8a030'); }
  // falling leaves where the hedge burnt away
  if (hurt) for (let i = 0; i < 5; i++) {
    const L = m.part(`leaf${i}`, { box: [-2, 0, -2, 3, 3, 3], pivot: [0, 0, 0], shade: 0 });
    L.paint([[0, 0, 0, i % 2 ? '#8ede5e' : '#58b43e'], [1, 0, 0, i % 2 ? '#8ede5e' : '#58b43e'], [2, 0, 0, '#58b43e'], [0, 1, 0, '#368028'], [1, 1, 0, '#58b43e'], [2, 1, 0, '#8ede5e']]);
  }
  return m.build(animateStanding(n));
}

const animateStanding = (n) => (parts, { clip = 'idle', t = 0, k = 0 }, { scale } = {}) => {
  const R = rigFor(parts, scale ?? 1 / 16), hurt = n === 1;
  const h = clip === 'hit' ? pulse(k, 0.18) : 0, e = clip === 'defeated' ? easeOut(k) : 0;
  let A = 0, W = 0;                                                       // attack: raise the staff (W), then slam it down (A)
  if (clip === 'attack') { W = smooth(k / 0.3) * (1 - smooth((k - 0.3) / 0.1)); A = smooth((k - 0.3) / 0.12) * (1 - smooth((k - 0.5) / 0.4)); }
  const br = Math.sin(t * 1.6);
  R.move('body', 0, 0.35 * br - 6.5 * e - 0.8 * A, -3 * h + 3.2 * A - 1.2 * W);
  R.rot('body', 0.012 * br - 0.14 * h - 0.1 * W + 0.15 * A + 0.28 * e, 0.04 * Math.sin(t * 0.5), 0);
  R.rot('head', 0.03 * Math.sin(t * 1.6 + 0.5) - 0.28 * h - 0.2 * W + 0.12 * A + 0.55 * e, 0.12 * Math.sin(t * 0.5 + 1) * (clip === 'idle' ? 1 : 0.3), 0.03 * Math.sin(t * 0.8));
  R.rot('legR', 0.05 * e, 0, 0); R.rot('legL', -0.05 * e, 0, 0);
  R.rot('armR', 0.04 * Math.sin(t * 1.6 + 1) - 0.45 * h - 0.55 * A - 0.5 * W + 0.3 * e, 0, 0.04 * Math.sin(t * 1.2) - 0.22 * e);
  R.rot('shield', 0.02 * Math.sin(t * 1.4), 0, 0);
  R.rot('armL', 0.04 * Math.sin(t * 1.6 + 2) + 0.3 * h - 0.7 * W - 0.25 * A + 0.2 * e, 0, 0.02 * Math.sin(t * 1.3));
  R.rot('staff', -0.55 * W + 0.85 * A + 0.01 * Math.sin(t * 0.9) - 0.1 * h - 0.28 * e, 0, 0.006 * Math.sin(t * 1.1) + 0.12 * e);
  R.rot('lantern', 0.05 * Math.sin(t * 1.5) + 0.35 * h * Math.sin(k * 16) + 0.4 * A * Math.sin(k * 20), 0, 0.06 * Math.sin(t * 1.9 + 1) + 0.3 * h * Math.cos(k * 14));
  const fl = Math.sin(t * 11) * Math.sin(t * 7.3);
  R.scale('flame', 1 + 0.12 * fl, hurt ? 1 : 1 + 0.25 * fl + 0.2 * A, 1 + 0.12 * fl); R.move('flame', 0, 0, 0);
  for (let i = 0; i < 3; i++) R.rot(`fl${i}`, 0.08 * Math.sin(t * 1.5 + i * 1.7) + 0.4 * h * Math.sin(k * 18 + i), 0, 0.1 * Math.sin(t * 1.3 + i * 1.3) + 0.35 * h * Math.cos(k * 15 + i));
  for (let i = 0; i < 5; i++) if (parts[`leaf${i}`]) { const f = (t * 0.28 + i * 0.2) % 1, a = i * 2.1 + t * 0.6; R.move(`leaf${i}`, [-14, 12, -4, 4, 16][i] + 3 * Math.sin(a), 46 - 44 * f, [6, 4, 9, 7, 3][i] + 2 * Math.cos(a)); R.rot(`leaf${i}`, a, a * 0.7, 0); }
  flashAll(parts, clip === 'hit' ? 0.35 * pulse(k, 0.15) : 0, 0xffffff);
  if (!hurt) R.glow('lantern', 0.55 + 0.1 * fl + 0.25 * A, 0xffc860);
  else R.glow('lantern', clip === 'hit' ? 0.35 * pulse(k, 0.15) : 0.1, clip === 'hit' ? 0xffffff : 0xe8a030);
};

// ------------------------------------------------------------------ kneeling over his sword (beaten)
function kneeling() {
  const m = makeModel();
  // front leg: thigh forward, shin down, boot flat; back leg: the knee on the ground, shin trailing back
  const fl = m.part('legF', { box: [0, 0, -2, 14, 14, 18], pivot: [7, 11, 0], shade: 0.8 });
  fl.fill('rock', Taper([7, 11, 0], [7, 11.2, 10], 3.8, 3.4)); fl.fill('rock', Taper([7, 10, 10], [7, 3.6, 11], 3.3, 3.2));
  fl.fill('rock2', Sup(7, 11.4, 11.2, 3.4, 3, 2.6, 3)); fl.fill('rock2', Sup(7, 2, 13, 4.6, 2.2, 5.6, 3.5)); fl.fill('hedge2', Ell(7, 5, 11, 4, 1.4, 3));
  const bl = m.part('legB', { box: [-12, 0, -14, 0, 14, 4], pivot: [-5.5, 11, -1], shade: 0.8 });
  bl.fill('rock', Taper([-5.5, 11, -1], [-5.5, 2.4, 0], 3.7, 3.4)); bl.fill('rock', Taper([-5.5, 2.4, 0], [-5.5, 2.4, -10], 3.2, 3)); bl.fill('rock2', Sup(-5.5, 2.4, -11.5, 4, 2.2, 2.6, 3)); bl.fill('rock2', Sup(-5.5, 2.4, 0.8, 3.2, 2.6, 2.6, 3));
  const body = m.part('body', { box: [-14, 6, -11, 14, 28, 11], pivot: [0, 13, -1], shade: 0.7 });
  body.fill('rock', Sup(0, 20.5, -0.5, 11, 7.2, 7.6, 4.5));
  body.stain('rock2', (x, y) => y < 15.4); body.stain('rock2', Box(-1.6, 15, 4, 1.6, 27, 12));
  body.fill('hedge', both(Ell(0, 12, -0.5, 12.5, 3.9, 8.6), (x, y) => y < 13.6)); body.fill('hedge2', Ell(-9, 9.6, 4.5, 3, 2.2, 2.6)); body.fill('hedge2', Ell(2, 9, 7, 3.4, 2.2, 2.6));
  body.flower(0, 21, 7, '#ffffff', '#ffd34d', 1.9); body.flower(-7, 15.4, 6.6, '#ff9ec4', '#ffd34d', 1.7);
  for (const [x, y] of [[-9, 26], [10, 21], [4, 25]]) for (let k = 0; k < 4; k++) body.put(x, y + k, 4, k > 2 ? '#8ede5e' : '#58b43e');
  const head = m.part('head', { box: [-15, 22, -11, 15, 44, 13], pivot: [0, 26, 1], parent: 'body', shade: 0.75 });
  head.fill('rock', Sup(0, 32.5, 1.5, 11.5, 8.6, 9.6, 3.5)); head.stain('rock2', (x, y) => y < 28); head.stain('rock2', Box(-1.2, 35, 5, 1.2, 43, 14));
  head.stain('dark', Box(-8.9, 30.4, 7, 8.9, 34.4, 14)); for (const x of [-6, -5, 4, 5]) head.face(x, 32, '#4a5a4a');
  head.fill('hedge', both(Ell(0, 39, 1.5, 9.5, 5, 8), (x, y) => y > 38.6)); head.fill('hedge2', Ell(-4, 41, 4, 3, 1.4, 2.4)); head.fill('hedge2', Ell(5, 40.6, 0, 3, 1.4, 2.4));
  head.fill('hedge', Ell(-12, 32, 1.5, 2.7, 3.6, 3.2)); head.fill('hedge', Ell(12, 32, 1.5, 2.7, 3.6, 3.2));
  [-6, 0, 6].forEach((x, i) => {
    const by = i === 1 ? 42 : 41, F = m.part(`fl${i}`, { box: [x - 4, by - 1, -3, x + 4, by + 9, 6], pivot: [x, by, 1.5], parent: 'head', shade: 0 });
    for (let k = 0; k < 4; k++) F.put(x, by + k, 1.5, k > 2 ? '#8ede5e' : '#58b43e');
    F.flower(x, by + 5.2, 1.8, i < 2 ? HERO[i][0] : '#ffc4dc', i < 2 ? HERO[i][1] : '#ffd34d', 2.4);
  });
  // right arm to the pommel, left arm resting on the knee
  const aR = m.part('armR', { box: [-22, 12, -6, -2, 36, 22], pivot: [-13.5, 24, -0.5], parent: 'body', shade: 0.75 });
  aR.fill('hedge', Ell(-13.7, 25, -0.5, 6.3, 5, 5.8)); aR.fill('hedge2', Ell(-15, 27.4, 0, 3, 2.3, 2.8));
  aR.fill('rock2', Taper([-13.5, 22.5, 1], [-9.5, 30, 14], 3, 2.7)); aR.fill('rock', Ell(-9, 32, 17, 3.2, 3.2, 3.2));
  const aL = m.part('armL', { box: [2, 8, -6, 22, 32, 16], pivot: [13.5, 24, -0.5], parent: 'body', shade: 0.75 });
  aL.fill('hedge', Ell(13.7, 25, -0.5, 6.3, 5, 5.8)); aL.fill('hedge2', Ell(15.2, 27.4, 0, 3, 2.3, 2.8));
  aL.fill('rock2', Taper([14, 22.5, 1], [10.5, 16, 9], 3, 2.8)); aL.fill('rock', Ell(9.4, 14.6, 10, 3, 2.8, 3));
  // the planted sword
  const sw = m.part('sword', { box: [-16, 0, 13, -1, 39, 21], pivot: [-9, 0, 17], shade: 0.4 });
  sw.fill('silver', Taper([-9, 1, 17], [-9, 24, 17], 0.8, 3)); sw.fill('silver', Box(-11.4, 4, 16, -6.6, 25, 18)); sw.fill('iron', Box(-9.4, 6, 18, -8.6, 24, 18.4));
  sw.fill('brass', Box(-15, 25, 15.2, -3, 27.4, 18.8)); sw.fill('wood', Box(-9.9, 27.4, 16.1, -8.1, 32.4, 17.9)); sw.fill('brass', Ell(-9, 33.6, 17, 2.1, 2.1, 2.1));
  // fallen shield, lantern and staff on the ground
  const sd = m.part('gear', { box: [14, 0, -12, 36, 8, 26], pivot: [24, 0, 6], shade: 0.7 });
  sd.fill('wood', Ell(25, 1.4, 6, 9.4, 1.5, 9.2)); sd.fill('rock', both(Ell(25, 1.5, 6, 9.8, 1.8, 9.6), (x, y, z) => Math.hypot((x - 25) / 9.8, (z - 6) / 9.6) > 0.78));
  sd.fill('hedge', both(Ell(25, 1.7, 6, 7.6, 1.9, 7.4), (x, y, z) => Math.hypot((x - 25) / 7.6, (z - 6) / 7.4) > 0.64)); sd.fill('brass', Ell(25, 2.6, 6, 2.6, 1.2, 2.6));
  sd.fill('wood', Cyl('z', 31, 1.4, 1.4, -10, 22));
  sd.fill('iron', Box(29, 0, 17, 36, 2, 20)); sd.fill('iron', Box(29, 7, 17, 36, 8, 20));
  const lan = m.part('lanternD', { box: [26, 0, 13, 38, 10, 24], pivot: [31, 0, 18], shade: 0.3 });
  lan.fill('iron', Box(28.2, 0, 15, 36.2, 1.6, 21)); lan.fill('iron', Box(28.2, 5.6, 15, 36.2, 7.4, 21)); lan.fill('lampd', Box(29.4, 1.6, 16.2, 35, 5.6, 19.8));
  for (const [x, z] of [[28.2, 15], [35, 15], [28.2, 20], [35, 20]]) lan.fill('iron', Box(x, 1.6, z, x + 1.2, 5.6, z + 1.2));
  lan.paint([[33, 5, 19, '#1a1008'], [32, 4, 19, '#1a1008']]);
  m.part('ember', { box: [33, 4, 15, 38, 9, 21], pivot: [35, 5, 18], parent: 'lanternD', shade: 0 }).paint([[35, 5, 18, '#e8a030'], [36, 5, 18, '#c88028']]);
  // flowers and grass in the grass around him
  const gr = m.part('ground', { box: [-22, 0, -8, 18, 14, 22], pivot: [0, 0, 0], shade: 0 });
  const rg = rng(5);
  [[-18, 7, 8], [12, 14, 6], [-3, 17, 7], [16, 2, 5], [-20, -1, 4], [3, 4, 6]].forEach(([x, z, h], i) => {
    for (let k = 0; k < h; k++) { gr.put(x, k, z, k > h - 3 ? '#8ede5e' : '#58b43e'); if (k % 3 === 2) gr.put(x + (i % 2 ? 1 : -1), k, z, '#368028'); }
    gr.flower(x, h + 1.6, z, ['#ffffff', '#ff9ec4', '#ffe27a', '#b99cff', '#ffffff', '#ffc4dc'][i], i === 2 ? '#e07a2a' : '#ffd34d', 2);
  });
  for (let i = 0; i < 2; i++) { const W = m.part(`wisp${i}`, { box: [-3, -3, -3, 3, 3, 3], pivot: [0, 0, 0], shade: 0 }); W.paint([[0, 0, 0, '#ffffff'], [-1, 0, 0, '#fff3b0'], [1, 0, 0, '#fff3b0'], [0, 1, 0, '#fff3b0'], [0, -1, 0, '#fff3b0']]); }
  return m.build((parts, { clip = 'idle', t = 0, k = 0 }, { scale } = {}) => {
    const R = rigFor(parts, scale ?? 1 / 16);
    const h = clip === 'hit' ? pulse(k, 0.2) : 0, e = clip === 'defeated' ? easeOut(k) : 1, up = 1 - e;   // up: still rising from the fall
    const br = Math.sin(t * 1.3), A = clip === 'attack' ? smooth(k / 0.3) * (1 - smooth((k - 0.55) / 0.45)) : 0;
    R.rot('body', 0.07 + 0.01 * br - 0.12 * h - 0.25 * up - 0.05 * A, 0, 0); R.move('body', 0, 0.2 * br + 2.5 + 6 * up + 0.8 * A, -1.5 * h);
    R.rot('head', 0.3 + 0.03 * Math.sin(t * 1.3 + 1) - 0.2 * h - 0.5 * up - 0.3 * A, 0, 0.02 * Math.sin(t * 0.7));
    R.rot('armR', 0.3 * up, 0, 0); R.rot('armL', 0.2 * up, 0, 0);
    for (let i = 0; i < 3; i++) R.rot(`fl${i}`, 0.06 * Math.sin(t * 1.4 + i * 1.7) + 0.3 * h * Math.sin(k * 18), 0, 0.09 * Math.sin(t * 1.2 + i * 1.3));
    R.rot('ember', 0, 0, 0); R.scale('ember', 1, 1 + 0.5 * Math.sin(t * 6), 1); R.move('ember', 0, 0.6 * Math.sin(t * 3), 0);
    for (let i = 0; i < 2; i++) { const f = (t * 0.22 + i * 0.5) % 1; R.move(`wisp${i}`, [2, 7][i] + 2 * Math.sin(t * 1.5 + i * 3), 34 + 30 * f, [8, 4][i]); R.scale(`wisp${i}`, Math.sin(Math.PI * f) * 1.2 + 0.05); }
    flashAll(parts, 0.35 * pulse(k, 0.15) * (clip === 'hit' ? 1 : 0), 0xffffff);
  });
}

export default {
  id: 'warden',
  states: { 3: () => standing(3), 2: () => standing(2), 1: () => standing(1), 0: () => kneeling() },
  fx: { glow: '#fff3b0', particles: 'petals' },
};
