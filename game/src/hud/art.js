// Art for the HUD: rank gems and hearts (pixel art), player portraits and the boss icon (rendered from the voxel models, see src/scene/portrait.js).
import { svg } from '../pixel/engine.js';
import { gem, heart, heartEmpty } from '../assets/icons/index.js';
import { esc } from './dom.js';
import { PLAYERS } from '../game/world.js';
import { loadoutKey } from '../scene/logic.js';
import { portraitUrl, bossIconUrl } from '../scene/portrait.js';
import { appearanceKey } from '../scene/appearance-key.js';

const cache = new Map();
const memo = (key, fn) => { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); };

// One heart pip: full = a hero still to strike, empty = struck.
export const heartSvg = (full) => memo(full ? 'heart' : 'heart-empty', () => svg(full ? heart() : heartEmpty(), 'heart'));
// rank: 0 Wood .. 7 Challenger.
export const gemSvg = (rank) => memo(`gem${rank}`, () => svg(gem(Math.max(0, Math.min(7, rank)))));

// Portraits are the head and shoulders of the voxel character (front view, idle pose, src/scene/portrait.js) in the player's
// current gear and appearance, so they match the figures on the stage and change when something is equipped. Where that is not possible
// (no WebGL, a model that fails: logged) a neutral tile with the player's initial stands in; there is no 2D drawing. Whoever owns the
// loadouts (main.js) tells us how to read them with setPortraitSource(id => loadout, id => appearance?), then calls refreshPortraits()
// after a change.
// portraitHtml(id) keeps its signature: it returns the portrait of the player's current loadout, wrapped in a
// <span data-portrait="id"> that refreshPortraits() finds and redraws.
let loadoutOf = () => null, appearanceOf = () => null;
export function setPortraitSource(fn, appearanceFn) {
  loadoutOf = typeof fn === 'function' ? fn : () => null;
  appearanceOf = typeof appearanceFn === 'function' ? appearanceFn : () => null;
}

const faceMarkup = (id) => {
  const loadout = loadoutOf(id) ?? {}, appearance = appearanceOf(id);
  return memo('face-' + id + '-' + loadoutKey(loadout) + '-' + appearanceKey(appearance), () => {
    const url = portraitUrl(id, loadout, appearance);
    if (url) return '<img class="portrait" src="' + url + '" alt="" draggable="false" style="display:block;width:100%;height:100%;image-rendering:pixelated">';
    const name = PLAYERS.find((p) => p.id === id)?.name ?? id;
    return '<div class="face-tile" aria-hidden="true">' + esc(name.slice(0, 1).toUpperCase()) + '</div>';
  });
};
export const portraitHtml = (id) => '<span class="pface" data-portrait="' + esc(id) + '">' + faceMarkup(id) + '</span>';
export function refreshPortraits(root = document) {
  root.querySelectorAll('[data-portrait]').forEach((el) => { el.innerHTML = faceMarkup(el.dataset.portrait); });
}

// The boss as a small idle picture (rendered from its voxel model) for the state with `remaining` heroes still to strike (3 = full
// strength, 0 = beaten). Empty when it cannot be rendered (no WebGL, a model that fails: logged).
export const bossIconHtml = (id, remaining = 3) => memo(`boss-${id}-${remaining}`, () => {
  const url = bossIconUrl(id, remaining);
  return url ? '<img class="boss-art-img" src="' + url + '" alt="" draggable="false" style="display:block;width:100%;height:100%;image-rendering:pixelated">' : '';
});
