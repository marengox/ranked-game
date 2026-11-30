// Registry of voxel bosses: one file per boss id (src/game/world.js BOSSES), e.g. echo.js. Add a boss by adding a
// file; never edit this registry to list it. Contract: docs/ranked-game-voxel.md "Boss module".
const modules = import.meta.glob(['./*.js', '!./index.js'], { eager: true });
const byId = new Map(Object.entries(modules).map(([path, m]) => [path.slice(2, -3), m.default]));
export const voxelBoss = (id) => byId.get(id) ?? null;
export const voxelBossIds = () => [...byId.keys()];
