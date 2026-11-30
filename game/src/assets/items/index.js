// Registry of the items' non-voxel art: every file in this folder except index.js is one item, named after its catalog id
// (src/game/catalog.js), e.g. rag-tunic.js. The characters themselves are voxel models (src/voxel/items/<item id>.js); what is
// left here is what the voxel module does not carry:
//   icon   the 24x24 baked inventory icon, hand-drawn pixel art (the wardrobe, the player panel, the collection)
//   aura   aura items only: { kind, particle, colors, density, size? } the scene draws around the wearer (docs/ranked-game-voxel.md)
// An item module's default export is { id, icon } or { id, aura, icon }. Add an item by adding a file; never edit this registry.
//
// import.meta.glob only exists under Vite; in plain node (tests, tools) the registry is empty and tests import the files by name.
let modules = {};
try {
  modules = import.meta.glob(['./*.js', '!./index.js'], { eager: true });
} catch {
  modules = {};
}
const byId = new Map(Object.entries(modules).map(([path, m]) => [path.slice(2, -3), m.default]));

export const itemArt = (id) => byId.get(id) ?? null;
export const itemArtIds = () => [...byId.keys()];
