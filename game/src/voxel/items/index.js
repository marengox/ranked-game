// Registry of voxel item art: one file per catalog item id (src/game/catalog.js), e.g. rag-tunic.js. Add an item
// by adding a file; never edit this registry to list it. Contract: docs/ranked-game-voxel.md "Item module".
const modules = import.meta.glob(['./*.js', '!./index.js'], { eager: true });
const byId = new Map(Object.entries(modules).map(([path, m]) => [path.slice(2, -3), m.default]));
export const voxelItem = (id) => byId.get(id) ?? null;
export const voxelItemIds = () => [...byId.keys()];
