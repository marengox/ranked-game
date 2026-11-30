// Demo item (offHand slot, held): a round shield facing forward (+z), held by its back.
export default {
  id: 'demo-shield', slot: 'offHand',
  held: {
    model: (kit) => {
      const g = kit.grid(15, 15, 4);
      kit.fill(g, 'gold', kit.Cyl('z', 7.5, 7.5, 7.2, 1, 4));          // rim
      kit.fill(g, 'robe', kit.Cyl('z', 7.5, 7.5, 5.8, 2, 4));          // face
      kit.fill(g, 'brass', kit.Cyl('z', 7.5, 7.5, 2.2, 3, 4));         // boss
      kit.fill(g, 'leather', kit.Box(6, 5, 0, 9, 10, 1));              // the strap the fist closes on
      return g;
    },
    grip: [7.5, 7.5, 0.5],
  },
};
