import test from 'node:test';
import assert from 'node:assert/strict';
import { createDistrict } from '../src/world/district.js';
import { createPlots } from '../src/world/plots.js';
import { memoryStorage } from '../src/game/inventory.js';
import { openPlotPicker } from '../src/village/plot-picker.js';
import { setImmediate as flush } from 'node:timers/promises';

function controls(t) {
  const context = new Proxy({}, { get: (o, k) => o[k] ?? (() => {}) });
  class Element extends EventTarget {
    ownerDocument = doc;
    children = [];
    dataset = {};
    style = {};
    textContent = '';
    constructor(tagName) { super(); this.tagName = tagName; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(key, value) { this[key] = value; }
    getContext() { return context; }
    click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
    focus() {}
    get all() { return [this, ...this.children.flatMap(child => child.all)]; }
  }
  const doc = { createElement: tag => new Element(tag) };
  const previous = globalThis.document;
  globalThis.document = doc;
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  let panel;
  const root = doc.createElement('div'), messages = [], trips = [];
  return {
    options: {
      root,
      openPanel(next) {
        panel = next;
        return () => { next.onClose(); panel = null; };
      },
      notify: text => messages.push(text),
      travelTo: to => { trips.push(to); return true; },
    },
    get panel() { return panel; },
    get all() { return panel.content.all; },
    button(label) {
      const button = this.all.find(node => node.tagName === 'button' && node.textContent === label);
      assert.ok(button, 'Missing ' + label);
      return button;
    },
    trips, messages,
  };
}

test('plot picker previews real terrain without moving, confirms once, then travels to the accepted Gate', async t => {
  const ui = controls(t);
  const data = { me: 'ada', source: 'fixture', board: { players: [{ id: 'ada' }, { id: 'ben' }] } };
  const plots = createPlots({ data, storage: memoryStorage() });
  const district = createDistrict(plots.fixtureDistrict());
  openPlotPicker({ ...ui.options, plots, district });
  await flush();
  assert.ok(ui.all.some(el => el.tagName === 'canvas'));
  const rows = ui.all.filter(el => el.dataset.slot !== undefined);
  assert.equal(rows.length, 64);
  rows.at(-1).click();
  ui.button('Move Home here').click();
  ui.button('Not yet').click();
  assert.equal((await plots.read()).slot, 0);
  assert.equal(ui.trips.length, 0);
  ui.button('Move Home here').click();
  const confirm = ui.button('Confirm move');
  confirm.click();
  confirm.click();
  await flush();
  assert.equal((await plots.read()).slot, 65);
  assert.deepEqual(ui.trips, [district.lots[65].gate]);
  assert.equal(ui.panel, null);
});

test('a lost claim re-surveys the available list without automatically accepting another plot', async t => {
  const ui = controls(t);
  const data = { me: 'ada', source: 'fixture', board: { players: [{ id: 'ada' }, { id: 'ben' }] } };
  const storage = memoryStorage();
  const plots = createPlots({ data, storage });
  const other = createPlots({ data: { ...data, me: 'ben' }, storage });
  const district = createDistrict(plots.fixtureDistrict());
  openPlotPicker({ ...ui.options, plots, district });
  await flush();
  ui.all.find(el => el.dataset.slot === '5').click();
  ui.button('Move Home here').click();
  await other.select({ from: 1, slot: 5 });
  ui.button('Confirm move').click();
  await flush();
  assert.ok(!ui.all.some(el => el.dataset.slot === '5'));
  assert.ok(ui.all.some(el => /changed/i.test(el.textContent)));
  assert.equal((await plots.read()).slot, 0);
  assert.deepEqual(ui.trips, []);
});
