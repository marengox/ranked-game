// Registry of shared hall art (tavern, guild hall and Map Room interiors): one module per id, added by adding a file.
// Contract: the same as src/home/art/furniture (export default { id, build, animate?, light? }); footprints in catalog.js.
const modules = import.meta.glob(['./*.js', '!./index.js', '!./catalog.js'], { eager: true });
const byId = new Map(Object.entries(modules).map(([path, m]) => [path.slice(2, -3), m.default]));
export const hallPropArt = (id) => byId.get(id) ?? null;
export const hallArt = hallPropArt;
export const hallPropArtIds = () => [...byId.keys()];
export { HALL_PROPS, hallProp } from './catalog.js';
