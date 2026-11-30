// The cache key of a player's appearance (hair, skin, ... the home-world worker's src/game/appearance.js). That module may not exist on
// every branch yet, so it is picked up when present; without it a JSON string stands in. No appearance (null) has the empty key.
const mod = Object.values(import.meta.glob('../game/appearance.js', { eager: true }))[0];
export const appearanceKey = (a) => (a == null ? '' : typeof mod?.appearanceKey === 'function' ? mod.appearanceKey(a) : JSON.stringify(a));
