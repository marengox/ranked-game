// DEV ONLY: mounts the home UI on the stand-in world (dev-world.js) with the real home client (offline fallback, localStorage) and a
// fake inventory. See dev.html.
import '../../hud/hud.css';
import '../../hud/themes/haunted.css';
import '../../hud/themes/glacier.css';
import '../../hud/themes/meadow.css';
import '../../hud/themes/volcano.css';
import '../../hud/equipment/equipment.css';
import { ITEMS } from '../../game/catalog.js';
import { PLAYERS } from '../../game/world.js';
import { loadHome } from '../../game/home-client.js';
import { createDevWorld } from './dev-world.js';
import { mountHomeUi } from './index.js';

const q = new URLSearchParams(location.search);
const owner = q.get('owner') ?? 'cleo', me = q.get('me') === 'none' ? null : (q.get('me') ?? owner);
if (q.get('reset')) Object.keys(localStorage).filter((k) => k.startsWith('ranked-game:v1:')).forEach((k) => localStorage.removeItem(k));
// a generous fake inventory for the owner: the rags, every uncommon and rare item, and the haunted season's boss and season drops
const pick = (f) => ITEMS.filter(f).map((i) => ({ item: i.id, week: i.source.kind === 'default' ? null : '2026-10-05', reason: 'dev' }));
const mine = [...pick((i) => i.source.kind === 'default' || ['uncommon', 'rare'].includes(i.rarity)), ...pick((i) => i.source.kind === 'boss' && i.source.boss === 'echo'), ...pick((i) => i.source.kind === 'season' && i.source.theme === 'haunted')];
const game = { inventory: { ben: mine, cleo: mine, ada: mine }, me };
const opts = { owner, fetch: null, game };
const client = await loadHome({ ...opts, me });
if (!client.guestbook.length && !q.get('empty')) {
  const seed = [['ben', 'Love the fireplace. Where did you get the rug?'], ['ada', 'Nice armor stand!']];
  for (const [by, text] of seed) if (by !== owner) await (await loadHome({ ...opts, me: by })).sign(text);
}
document.getElementById('who').textContent = (PLAYERS.find((p) => p.id === owner)?.name ?? owner).toUpperCase() + "'S HOME";
const world = createDevWorld({ container: document.getElementById('stage'), home: client.home });
const ui = mountHomeUi({ container: document.getElementById('ui'), world, client, game, me, owner, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches });
window.__dev = { world, ui, client, game };
if (q.get('edit')) await ui.startEdit();
if (q.get('book')) ui.openGuestbook();
