// Construction stays inside the editor's catalog. The footprint uses the exact
// candidate rooms, not a second description of where the doors and wings go.
import { esc } from '../../hud/dom.js';

const floorName = (r) => `Floor ${r.level + 1}`;
export function roomOptions(spaces) {
  return [...spaces].sort((a, b) => a.level - b.level).map((r) =>
    `<option value="${esc(r.id)}">${floorName(r)} · ${esc(r.name)}</option>`).join('');
}

function footprint(spaces, added) {
  const rooms = [...spaces, ...added];
  const lo = (i) => Math.min(...rooms.map((r) => r.origin[i])) - 1;
  const span = (i) => Math.max(...rooms.map((r) => r.origin[i] + r.size[i])) - lo(i) + 1;
  const box = `${lo(0)} ${lo(1)} ${span(0)} ${span(1)}`;
  return [...new Set(added.map((r) => r.level))].map((level) => {
    const shapes = rooms.filter((r) => r.level === level).map((r) => {
      const [x, z] = r.origin, [w, d] = r.size;
      return `<rect class="${added.includes(r) ? 'new' : ''}" x="${x}" y="${z}" width="${w}" height="${d}"/>`;
    });
    return `<span><svg aria-hidden="true" viewBox="${box}">${shapes.join('')}</svg>F${level + 1}</span>`;
  }).join('');
}

function proposal(plan, { home, conflict }) {
  const { preview, reason, name, area, description } = plan;
  return `<article class="hm-plan">
    <header><strong>${esc(name)}</strong><span>+${area} tiles</span></header>
    <p>${esc(description)}</p>
    ${preview ? `<div class="hm-blueprint">${footprint(home.spaces, preview)}
      <div>${preview.map((r) => `<div>${esc(r.name)} · ${r.size.join(' × ')}</div>`).join('')}</div></div>` : ''}
    ${reason ? `<p class="hm-blocked">${esc(reason)}</p>` : ''}
    <button type="button" class="hm-btn primary" data-build="${esc(plan.id)}" aria-label="Add ${esc(name)} to draft" ${reason || conflict ? 'disabled' : ''}>ADD TO DRAFT</button>
  </article>`;
}

export function buildMenu(state, plans) {
  const available = plans.filter((p) => p.available);
  const chosen = plans.filter((p) => p.built);
  const waiting = plans.filter((p) => !p.available && !chosen.some((c) => c.stage === p.stage));
  const ranks = [...new Set(waiting.map((p) => p.rank))];
  const rooms = state.home.spaces.map((r) => {
    const plan = chosen.find((p) => p.rooms.some((added) => added.id === r.id));
    const label = plan ? `${plan.rank} · ${plan.saved ? 'Built' : 'Draft'}` : 'Built';
    return `<button type="button" class="hm-room" data-room="${esc(r.id)}" aria-pressed="${r.id === state.space}">
      <span>${esc(r.name)}<small>${floorName(r)} · ${r.size.join(' × ')}</small></span><small>${esc(label)}</small></button>`;
  });
  const locked = ranks.map((rank) => {
    const choices = waiting.filter((p) => p.rank === rank), first = choices[0];
    const prior = plans.find((p) => p.stage === first.stage - 1);
    const needs = [];
    if (!first.unlocked) needs.push('Reach ' + rank);
    if (prior && !chosen.some((p) => p.stage === prior.stage)) needs.push('Build ' + prior.rank + ' first');
    return `<div class="hm-future"><strong>${esc(rank)}</strong> · ${esc(needs.join(' · '))}
      <p>${choices.map((p) => `${esc(p.name)} (+${p.area})`).join(' or ')}</p></div>`;
  });
  return `<div class="hm-build">
    <p>Choose one plan per rank. Preview privately and undo before saving. <b>Saved plans are permanent.</b></p>
    ${available.length ? `<div class="hm-cat"><span>AVAILABLE</span><span>${esc(available[0].rank.toUpperCase())}</span></div>
      ${available.map((p) => proposal(p, state)).join('')}` : ''}
    <div class="hm-cat"><span>YOUR HOME</span><span>${state.home.spaces.length} ${state.home.spaces.length === 1 ? 'AREA' : 'AREAS'}</span></div>
    ${rooms.join('')}
    ${locked.length ? `<div class="hm-cat"><span>LOCKED</span><span>RANK REWARDS</span></div>${locked.join('')}` : ''}
  </div>`;
}
