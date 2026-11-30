// The pure game rules the server shares with the browser game (copied from the game's src/game/; keep in step).
export { computeInventory, launchWeekOf, GAME_LAUNCH_WEEK } from './shared/rewards.js';
export { ITEMS, SLOT_IDS, DEFAULT_ITEMS, itemById } from './shared/catalog.js';
export { resolveLoadout } from './shared/loadout.js';
export { validateAppearance, defaultAppearance, appearanceKey } from './shared/appearance.js';
export { trophiesOf, TROPHIES } from './shared/trophies.js';
export { defaultHome, sanitizeHome, settleHome, checkHomeSet, describeHomeErrors, normalizeGuestbookText, GUESTBOOK } from './shared/home.js';
export { LOCATION_SOURCES, LOCATIONS_PER_WEEK, cleanLocation, locationsOf, DEMO_LOCATIONS } from './shared/locations.js';
