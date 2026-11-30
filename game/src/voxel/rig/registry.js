// Where the rig finds its inputs, safely in both vite (import.meta.glob) and plain node (tests, tools):
//   defaultItemArt(id) -> item module | null    items/<id>.js, plus the rig's own demo items (rig/examples/)
//   defaultBody()      -> { baseGrids, identityGrids }   the real body (body/index.js) when present, else the stand-in
// In node import.meta.glob does not exist: pass itemArt / body explicitly (the tests do).
import * as standin from './standin-body.js';

// vite rewrites the import.meta.glob(...) calls themselves (the property does not exist at runtime), so detect node by
// letting the call throw.
const attempt = (f) => { try { return f(); } catch { return {}; } };
const globbed = {
  items: attempt(() => import.meta.glob(['../items/*.js', '!../items/index.js'], { eager: true })),
  demos: attempt(() => import.meta.glob('./examples/*.js', { eager: true })),
  body: attempt(() => import.meta.glob('../body/index.js', { eager: true })),
};

const byId = new Map();
for (const [path, m] of Object.entries(globbed.demos)) if (m.default) byId.set(path.slice('./examples/'.length, -3), m.default);
for (const [path, m] of Object.entries(globbed.items)) if (m.default) byId.set(path.slice('../items/'.length, -3), m.default);

export const defaultItemArt = (id) => byId.get(id) ?? null;
export const registryItemIds = () => [...byId.keys()];
const realBody = Object.values(globbed.body)[0];
export const hasRealBody = () => !!(realBody && typeof realBody.baseGrids === 'function');
export const defaultBody = () => (hasRealBody() ? realBody : standin);
