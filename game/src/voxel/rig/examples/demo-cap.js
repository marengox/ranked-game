// Demo item (head slot, hides all the hair): a green cap. Used by the guide's worked example and the tests.
// Not a catalog item: real items live in src/voxel/items/<catalog id>.js.
export default {
  id: 'demo-cap', slot: 'head',
  hides: { hair: 'all' }, // a snug cap: no hair shows under it. 'top' would leave the low hair (sideburns, nape) showing
  worn: {
    head: (kit) => {
      const skull = kit.bbox(kit.body), cx = kit.origin[0];
      const brow = Math.round(skull.y0 + (skull.y1 - skull.y0) * 0.7);
      // the cap is a skin 2 voxels thick grown over what is on the head (kit.below: with the hair hidden, the bare skull),
      // above the brow only; the colour is a function of position, so the band at the brow can be leather
      const g = kit.shell((x, y) => y >= brow, 2, (x, y) => (y > brow + 1 ? 'cap' : 'leather'));
      // a brim over the front, found from the surface so it follows whatever head it sits on
      const front = kit.frontZ(Math.floor(cx), brow);
      kit.fill(g, 'leather', kit.Box(cx - 6.5, brow - 1, front - 2, cx + 6.5, brow + 1, front + 3.5));
      // a brass button on top
      const top = kit.bbox(g).y1;
      kit.paint(g, [[Math.floor(cx), top, Math.floor(kit.origin[2]), 'brass']]);
      return g;
    },
  },
};
