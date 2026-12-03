// Exercise actual browser controllers with only rendering/3D adapters replaced by tiny fakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import fixture from '../src/data/fixture.json' with { type: 'json' };
import { derive } from '../src/data/derive.js';

const dataModule = (source) => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
async function browserSource(path, replacements = {}) {
  const url = new URL(path, import.meta.url);
  let source = (await readFile(url, 'utf8')).replace(/^import\s+['"][^'"]+\.css['"];?\s*$/gm, '');
  source = source.replace(/from (['"])(\.[^'"]+)\1/g, (_, quote, name) => `from ${JSON.stringify(replacements[name] ? dataModule(replacements[name]) : new URL(name, url).href)}`);
  return source;
}
async function browserModule(path, replacements = {}) { return import(dataModule(await browserSource(path, replacements))); }
class Element extends EventTarget {
  constructor() { super(); this.nodes = {}; this.classList = { add() {}, contains() { return false; } }; this.isConnected = true; }
  querySelector(selector) { return this.nodes[selector] ?? null; }
  querySelectorAll() { return []; }
  contains() { return false; }
  setAttribute() {}
  focus() {}
  append() {}
  remove() { this.isConnected = false; }
}
const art = 'export const portraitHtml = () => ""; export const gemSvg = () => "";';

test('HUD live redraw keeps selected player and preserves wardrobe while disposing old panel subscriptions', async () => {
  const old = { requestAnimationFrame: globalThis.requestAnimationFrame, innerWidth: globalThis.innerWidth, innerHeight: globalThis.innerHeight };
  const closes = [];
  globalThis.__livePanelCloses = closes;
  globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
  globalThis.innerWidth = 1200; globalThis.innerHeight = 800;
  try {
    const { createHud } = await browserModule('../src/hud/hud.js', {
      './art.js': art,
      './charts.js': 'export const chartHTML=()=>"", sparkHTML=()=>"", keyHTML=()=>"", mountCharts=()=>{}, seasonChart=(c)=>c;',
      './player-panel.js': 'export const openPlayerPanel=()=> (options)=>globalThis.__livePanelCloses.push(options);',
      './boss-panel.js': 'export const openBossPanel=()=>()=>{};',
    });
    const root = new Element(); root.nodes['.hud'] = new Element(); root.nodes['.h-sel'] = new Element();
    const hud = createHud(root, {});
    const state = derive(structuredClone(fixture.board));
    hud.render(state); const selected = { kind: 'player', id: state.players[0].id }; hud.select(selected);
    hud.render(state); assert.deepEqual(hud.selected, selected);
    assert.deepEqual(closes, [{ preserveWardrobe: true }]);
    hud.select(null); assert.equal(closes.length, 2); assert.equal(closes[1], undefined);
  } finally { Object.assign(globalThis, old); delete globalThis.__livePanelCloses; }
});

test('actual HUD/player/equipment redraw reuses wardrobe, preserves draft and closes safely after host disposal', async () => {
  const old = { location: globalThis.location, document: globalThis.document, requestAnimationFrame: globalThis.requestAnimationFrame,
    innerWidth: globalThis.innerWidth, innerHeight: globalThis.innerHeight, state: globalThis.__liveWardrobe };
  globalThis.location = { search: '' }; globalThis.__liveWardrobe = { opened: 0 };
  globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
  globalThis.innerWidth = 1200; globalThis.innerHeight = 800;
  globalThis.document = { body: new Element(), activeElement: null };
  class EquipmentHost extends Element {
    set innerHTML(html) {
      this.html = html; this.nodes = {};
      if (html) for (const selector of ['[data-slots]', '[data-open]', '[data-n]', '[data-new]']) this.nodes[selector] = new Element();
    }
  }
  class PanelHost extends Element {
    set innerHTML(html) {
      const previous = this.nodes['[data-mount="equipment"]'];
      if (previous) previous.innerHTML = ''; // expose stale onClose callbacks that query a disposed subtree
      this.nodes = {};
      if (html) {
        this.nodes['[data-close]'] = new Element();
        this.nodes['[data-mount="equipment"]'] = new EquipmentHost();
      }
    }
  }
  class HudRoot extends Element {
    set innerHTML(html) { this.html = html; this.nodes = { '.hud': new Element(), '.h-sel': new PanelHost() }; }
  }
  try {
    const summary = await browserSource('../src/hud/equipment/summary.js', {
      './icons.js': 'export const itemIconUrl=()=>"", emptySlotUrl=()=>"", slotGlyphUrl=()=>"";',
      './wardrobe.js': `export function openWardrobe(options) {
        const off=options.game.on("change",()=>{});
        const handle={ draft:{hair:"unsaved"}, closed:false, close(){
          if(this.closed)return; this.closed=true;off();options.onClose();
        }};
        globalThis.__liveWardrobe.opened++;globalThis.__liveWardrobe.handle=handle;return handle;
      }`,
    });
    const playerPanel = await browserSource('../src/hud/player-panel.js', { './art.js': art, './equipment/summary.js': summary });
    const { createHud } = await browserModule('../src/hud/hud.js', {
      './art.js': art, './player-panel.js': playerPanel,
      './charts.js': 'export const chartHTML=()=>"",sparkHTML=()=>"",keyHTML=()=>"",mountCharts=()=>{},seasonChart=(c)=>c;',
      './boss-panel.js': 'export const openBossPanel=()=>()=>{};',
    });
    const listeners = new Set();
    const game = { loadouts: {}, inventory: {}, unseen: [], canEdit: () => true,
      on: (event, fn) => { const key = { event, fn }; listeners.add(key); return () => listeners.delete(key); } };
    const root = new HudRoot(), hud = createHud(root, {}), state = derive(structuredClone(fixture.board));
    hud.render(state, { game, me: 'ben' }); hud.select({ kind: 'player', id: 'ben' });
    const equipment = () => root.nodes['.h-sel'].nodes['[data-mount="equipment"]'];
    equipment().nodes['[data-open]'].dispatchEvent(new Event('click'));
    const wardrobe = globalThis.__liveWardrobe.handle;
    assert.equal(listeners.size, 5, 'four panel listeners and one independent wardrobe listener');
    const oldEquipment = equipment();
    hud.render(state, { game, me: 'ben' });
    assert.deepEqual(oldEquipment.nodes, {}, 'old subtree really was disposed');
    assert.equal(listeners.size, 5, 'old panel listeners removed and replaced, wardrobe listener retained once');
    equipment().nodes['[data-open]'].dispatchEvent(new Event('click'));
    assert.equal(globalThis.__liveWardrobe.opened, 1, 'new panel reuses active handle rather than opening a duplicate');
    assert.deepEqual(wardrobe.draft, { hair: 'unsaved' }); assert.equal(wardrobe.closed, false);
    assert.doesNotThrow(() => wardrobe.close()); assert.equal(listeners.size, 4);
    equipment().nodes['[data-open]'].dispatchEvent(new Event('click'));
    assert.equal(globalThis.__liveWardrobe.opened, 2, 'closed handle can be reopened');
    const second = globalThis.__liveWardrobe.handle;
    hud.render(state, { game, me: 'ben' }); assert.equal(second.closed, false);
    hud.select(null); assert.equal(second.closed, true, 'explicit panel close disposes the handed-off active wardrobe');
    assert.equal(listeners.size, 0);
  } finally {
    globalThis.location = old.location; globalThis.document = old.document; globalThis.requestAnimationFrame = old.requestAnimationFrame;
    globalThis.innerWidth = old.innerWidth; globalThis.innerHeight = old.innerHeight; globalThis.__liveWardrobe = old.state;
  }
});

test('open tools refresh details singleflight without reload recursion or losing player/tab/week/filter state', async () => {
  const old = { document: globalThis.document, window: globalThis.window };
  const slot = new Element(), root = new Element(); root.nodes['.tl-slot'] = slot;
  globalThis.document = { activeElement: null, createElement: () => root, body: new Element() };
  globalThis.window = new EventTarget();
  try {
    const { openTools } = await browserModule('../src/hud/tools/index.js', { '../art.js': art });
    let requests = 0, release, reloads = 0;
    const tools = openTools({ board: structuredClone(fixture.board), player: 'ben', tab: 'history',
      api: { week: async () => { requests++; return new Promise((resolve) => { release = resolve; }); } },
      reload: async () => { reloads++; },
    });
    tools.state.week.ben = fixture.board.openWeek;
    tools.state.repo.ben = 'some/repo'; tools.state.kind.ben = 'pr';
    const first = tools.update(structuredClone(fixture.board), { details: true });
    const second = tools.update(structuredClone(fixture.board), { details: true });
    assert.equal(requests, 1); release({ items: [] }); await Promise.all([first, second]);
    assert.equal(reloads, 0); assert.equal(tools.player, 'ben'); assert.equal(tools.state.tab, 'history');
    assert.equal(tools.state.week.ben, fixture.board.openWeek); assert.equal(tools.state.repo.ben, 'some/repo'); assert.equal(tools.state.kind.ben, 'pr');
    assert.equal(tools.state.work.status, 'ready'); tools.close();
    const byWorkButton = openTools({ board: structuredClone(fixture.board), player: 'ada', api: { week: async () => ({ items: [] }) } });
    assert.equal(byWorkButton.state.tab, 'history', 'WORK button opens directly to Match History');
    byWorkButton.close();
  } finally { Object.assign(globalThis, old); }
});
