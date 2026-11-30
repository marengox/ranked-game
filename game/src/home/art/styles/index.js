// Registry of room styles: floor-<id>.js and wall-<id>.js, one per style id in src/game/furniture.js FLOOR_STYLES /
// WALL_STYLES. Added by adding a file. Contract: docs/ranked-game-home.md "Home art modules".
const modules = import.meta.glob(['./*.js', '!./index.js'], { eager: true });
const byName = new Map(Object.entries(modules).map(([path, m]) => [path.slice(2, -3), m.default]));
export const floorStyle = (id) => byName.get('floor-' + id) ?? null;
export const wallStyle = (id) => byName.get('wall-' + id) ?? null;
