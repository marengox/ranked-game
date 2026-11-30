// Lint for one item module: does it compose, and what does it cost? Pure (node and browser). Used by the tests (for
// every file in items/) and handy in a REPL while drawing:
//   checkItem(art, { body?, id? }) -> { errors: [], warnings: [], stats: { bones: { [bone]: triangles }, held, attached, total } }
// Errors break the contract (the item would be ignored or part of it dropped); warnings are budget advice.
import { itemById } from '../../game/catalog.js';
import { GRIDS } from '../body/skeleton.js';
import { meshData } from '../engine.js';
import { createComposer, HELD_SLOTS, ATTACH_ANCHORS } from './compose.js';
import { defaultBody } from './registry.js';

// Triangle budgets for what ONE item adds (the whole character should stay under ~4k, see docs/ranked-game-voxel.md).
export const BUDGET = Object.freeze({ worn: 900, held: 700, attached: 900 });

const tris = (g, ramps) => meshData(g, { ramps }).indices.length / 3;
const parts = (m) => (m.parts ? Object.values(m.parts).map((p) => p.grid) : [m]);

export function checkItem(art, { body = defaultBody(), id = art?.id } = {}) {
  const errors = [], warnings = [], stats = { bones: {}, held: 0, attached: 0, total: 0 };
  if (!art || typeof art !== 'object') return { errors: ['the module has no default export object'], warnings, stats };
  const meta = itemById(id), slot = meta?.slot ?? art.slot;
  if (art.id !== id) errors.push(`id is "${art.id}", the file / catalog id is "${id}"`);
  if (!slot) errors.push('unknown catalog id and no art.slot (demo items set slot)');
  if (meta?.slot === 'aura') return { errors, warnings, stats }; // auras are the scene's, nothing to draw here
  for (const bone of Object.keys(art.worn ?? {})) if (!GRIDS[bone]) errors.push(`worn.${bone}: no such bone (bones: ${Object.keys(GRIDS).join(', ')})`);
  if (art.held && !HELD_SLOTS[slot]) errors.push('held is only for mainHand / offHand items');
  if (art.attached && art.attached.anchor && !ATTACH_ANCHORS.includes(art.attached.anchor)) errors.push('attached.anchor must be ' + ATTACH_ANCHORS.join(' or '));
  if (art.hides && art.hides.hair && !['all', 'top', 'crown'].includes(art.hides.hair)) errors.push("hides.hair must be 'all' or 'top'");
  if (!art.worn && !art.held && !art.attached && !art.aura) errors.push('nothing to draw: give worn, held or attached');
  if (slot === 'back' && !art.attached && !art.worn) errors.push('a back item needs attached (a cape or wings hang from the back anchor)');

  const issues = [];
  const make = (items) => createComposer({ itemArt: (i) => items[i] ?? null, body, warn: (k, m) => issues.push(m) });
  const bare = make({}).compose({ player: 'ben', loadout: {} });
  const dressed = make({ [id]: art }).compose({ player: 'ben', loadout: { [slot]: id } });
  errors.push(...issues);
  for (const bone of Object.keys(GRIDS)) {
    if (dressed.grids[bone].v.join() === bare.grids[bone].v.join()) continue; // separate composers: compare contents
    const delta = tris(dressed.grids[bone], dressed.ramps) - tris(bare.grids[bone], bare.ramps);
    stats.bones[bone] = delta; stats.total += delta;
  }
  for (const h of dressed.held) { stats.held = parts(h.model).reduce((n, g) => n + tris(g, { ...dressed.ramps, ...h.ramps }), 0); stats.total += stats.held; }
  for (const a of dressed.attached) { stats.attached = parts(a.model).reduce((n, g) => n + tris(g, { ...dressed.ramps, ...a.ramps }), 0); stats.total += stats.attached; }
  const worn = Object.values(stats.bones).reduce((a, b) => a + b, 0);
  if (worn > BUDGET.worn) warnings.push(`worn parts add ${worn} triangles (budget ${BUDGET.worn})`);
  if (stats.held > BUDGET.held) warnings.push(`the held model has ${stats.held} triangles (budget ${BUDGET.held})`);
  if (stats.attached > BUDGET.attached) warnings.push(`the attached model has ${stats.attached} triangles (budget ${BUDGET.attached})`);
  if (art.worn && !Object.keys(stats.bones).length && !issues.length) warnings.push('worn grids paint nothing new on the body (empty, or identical to the base)');
  return { errors, warnings, stats };
}
