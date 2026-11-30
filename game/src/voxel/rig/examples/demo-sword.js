// Demo item (mainHand slot, held): a short sword drawn upright (tip up, +y), gripped at the handle.
export default {
  id: 'demo-sword', slot: 'mainHand',
  held: {
    model: (kit) => {
      const g = kit.grid(9, 28, 3);
      kit.fill(g, 'leather', kit.Box(3.5, 0, 0.5, 5.5, 5, 2.5));                          // handle
      kit.fill(g, 'brass', kit.Box(3.5, 0, 0.5, 5.5, 1, 2.5));                            // pommel
      kit.fill(g, 'brass', kit.Box(0.5, 5, 0, 8.5, 7, 3));                                // crossguard
      kit.fill(g, 'silver', kit.Ext([[2.5, 7], [6.5, 7], [6.5, 23], [4.5, 27], [2.5, 23]], 0.5, 2.5)); // blade with a point
      kit.fill(g, 'iron', kit.Box(4, 7, 0.5, 5, 24, 2.5));                                // a darker fuller down the middle
      return g;
    },
    grip: [4.5, 2.5, 1.5], // the voxel point that sits in the hand
  },
};
