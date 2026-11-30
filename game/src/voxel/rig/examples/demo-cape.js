// Demo item (back slot, attached): a three-segment cape with its own ramp that sways on the character's clock and
// whips with the clips' energy. Shows the Model form (parts hang from the 'back' anchor) and animate().
const W = 13;
const seg = (kit, h, w) => {
  const g = kit.grid(W, h, 2);
  kit.fill(g, 'cloth', kit.Box((W - w) / 2, 0, 0, (W + w) / 2, h, 2));
  kit.paint(g, [[(W - w) / 2, 0, 1, 'cloth_trim'], [(W + w) / 2 - 1, 0, 1, 'cloth_trim']]);
  return g;
};
export default {
  id: 'demo-cape', slot: 'back',
  ramps: { cloth: ['#e9a0a0', '#b8323c', '#8a2230', '#5c1422', '#1c060c'], cloth_trim: ['#fff6b8', '#f2c94c', '#d09c2a', '#9a6a14', '#2e1d06'] },
  attached: {
    anchor: 'back',
    model: (kit) => ({
      parts: {
        top: { grid: seg(kit, 7, 11), pivot: [W / 2, 7, 1], at: [0, 1, -1] },
        mid: { grid: seg(kit, 7, 12), pivot: [W / 2, 7, 1], at: [0, -6.5, 0], parent: 'top' },
        low: { grid: seg(kit, 7, 13), pivot: [W / 2, 7, 1], at: [0, -6.5, 0], parent: 'mid' },
      },
    }),
  },
  // parts: the model's joints by name; state: { clip, t, k, time, reduced, energy }. Offsets from rest, every frame.
  animate(parts, { time, energy }) {
    const sway = Math.sin(time * 1.7), lag = 0.07 + energy * 0.35;
    parts.top.rotation.x = lag * 0.6 + sway * 0.02;
    parts.mid.rotation.x = lag * 0.7 + Math.sin(time * 1.7 - 0.8) * 0.04;
    parts.low.rotation.x = lag * 0.8 + Math.sin(time * 1.7 - 1.6) * 0.06;
    parts.low.rotation.z = Math.sin(time * 1.1) * 0.04;
  },
};
