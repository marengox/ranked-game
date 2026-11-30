// Registry of home furniture art: one module per id, added by adding a file (never by editing this registry).
// Contract: docs/ranked-game-home.md "Home art modules".
const modules = import.meta.glob(['./*.js', '!./index.js'], { eager: true });
const byId = new Map(Object.entries(modules).map(([path, m]) => [path.slice(2, -3), m.default]));
export const furnitureArt = (id) => byId.get(id) ?? null;
export const furnitureArtIds = () => [...byId.keys()];
