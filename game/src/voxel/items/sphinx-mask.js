// Riddler's Mask (face, epic): the Sphinx's trophy. A gold half-mask that leaves the eyes, brows, nose tip and mouth showing (the
// player stays recognisable): a gold diadem strap round the head with lapis inlay and a cyan gem from the Sphinx's crystal mane on the brow
// with a small gold crest above it, lapis-edged cheek plates under the eyes, and swept temple wings (lappets) in gold and
// lapis that stand off the head behind the ears, the Sphinx's fanned wings. It hides nothing. All layers hug whatever is on the head
// (kit.shell), so they sit over Ben's spikes, Cleo's glasses and Ada's bowl cut.
// Head grid: column c (the face's centre line is 0) is gx = c + 13; row r (model y) is gy = r - 23; the face's front plane is z = 9.
const RAMPS = {
  gold: ['#fff6b8', '#f2c94c', '#d09c2a', '#9a6a14', '#2e1d06'],
  lapis: ['#8fb0ff', '#3a62d8', '#2a46b0', '#1c3084', '#080f3a'],
  gem: ['#ffffff', '#7ff6ff', '#3cc4e0', '#2a90b8', '#0a1a40'],
};
// grid cell centre -> face column, model row, model z
const col = (x) => x - 13.5, row = (y) => Math.floor(y + 23), zed = (z) => z - 12;

export default {
  id: 'sphinx-mask',
  ramps: RAMPS,
  worn: {
    head: (kit) => {
      const g = kit.grid();
      const add = (grid) => kit.merge(g, grid);
      const solid = () => kit.merge(kit.clone(kit.below), g); // everything painted so far, so a layer can sit on the layers before it
      const layer = (region, mat) => add(kit.shell(region, 1, mat, { from: solid(), inner: false }));
      // the diadem: a strap round the head over the hair, three rows, a lapis stripe in the middle
      add(kit.shell((x, y) => row(y) >= 38 && row(y) <= 40, 2, (x, y) => (row(y) === 39 ? 'lapis' : 'gold'), { from: kit.body }));
      // a small gold crest over the strap, and the cyan gem on the brow, a diamond standing one voxel proud of the strap
      layer((x, y, z) => zed(z) > 0 && Math.abs(col(x)) <= 1 && row(y) >= 41 && row(y) <= 42, 'gold');
      layer((x, y, z) => zed(z) > 0 && ((Math.abs(col(x)) <= 1 && row(y) >= 38 && row(y) <= 40) || (Math.abs(col(x)) <= 2 && row(y) === 39)), 'gem');
      // cheek plates under the eyes, narrowing toward the mouth, lapis along the lower edge
      layer((x, y, z) => {
        const c = Math.abs(col(x)), r = row(y);
        return zed(z) > 0 && ((r === 31 && c >= 2.9 && c <= 8.6) || (r === 30 && c >= 3.9 && c <= 8.1) || (r === 29 && c >= 4.9 && c <= 7.1));
      }, (x, y) => (row(y) === 29 ? 'lapis' : 'gold'));
      // the temple wings: a lappet behind each ear, hanging from the strap and swept back, with lapis stripes
      const w = kit.grid();
      const poly = [[-2.5, 41], [-8, 41], [-9.5, 38], [-9.5, 32], [-7, 30.5], [-4.5, 33.5], [-2.5, 35.5]].map(([z, y]) => [z + 12, y - 23]);
      kit.fill(w, 'gold', kit.Ext(poly, 24, 26, 'x'));
      kit.fill(w, 'gold', kit.AND(kit.Ext(poly, 26, 27, 'x'), (x, y, z) => zed(z) < -6)); // the outer edge flares out behind
      kit.fill(w, 'lapis', (x, y, z) => kit.get(w, Math.floor(x), Math.floor(y), Math.floor(z)) && (row(y) === 37 || row(y) === 34) && zed(z) < -2.5);
      add(w); add(kit.mirror(w));
      return g;
    },
  },
};
