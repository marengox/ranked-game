import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from '../helpers.js';
import { issueSetupToken } from '../../src/core/setup.js';
import { validateSettings, ValidationError } from '../../src/core/settings.js';
import { readAudit } from '../../src/core/audit.js';
import '../../src/engine/config.js';

const east = { id: 'office-1', name: 'São Paulo', lat: -23.55, lon: -46.63, x: 28, z: 0 };
const west = { id: 'office-2', name: 'Osaka', lat: 34.69, lon: 135.5, x: -28, z: 0 };

test('HQ and regional weather are optional, independent and use numeric coordinates', () => {
  validateSettings({ 'company.office': null, 'company.regions': [east, west] });
  validateSettings({ 'company.office': { lat: -90, lon: 180 }, 'company.regions': [] });
  validateSettings({ 'company.regions': [{ ...east, lat: 90, lon: -180 }, { ...west, lat: 0, lon: 0 }] });
  for (const change of [{ lat: '0' }, { lon: null }, { lat: undefined }, { lat: -91 }, { lon: 181 }, { lat: NaN }, { lon: Infinity }, { extra: true }]) {
    assert.throws(() => validateSettings({ 'company.office': { lat: 0, lon: 0, ...change } }), ValidationError);
    assert.throws(() => validateSettings({ 'company.regions': [{ ...east, ...change }] }), ValidationError);
  }
});

test('each region needs an identity, a city and a distinct nearby place outside HQ', () => {
  const invalid = (regions, reason) => assert.throws(() => validateSettings({ 'company.regions': regions }), reason);
  invalid(null, /list/);
  invalid([null], /Region 1/);
  for (const id of ['', 'hq', 7, 'bad id', 'x'.repeat(65)]) invalid([{ ...east, id }], /id/i);
  for (const name of [' ', 7, 'x'.repeat(61)]) invalid([{ ...east, name }], /name/i);
  for (const x of [0, '28', 28.5, 5000]) invalid([{ ...east, x }], /place/i);
  invalid([east, { ...west, id: east.id }], /Region 2.*id/i);
  invalid([east, { ...west, x: east.x }], /Region 2.*place/i);
  invalid(Array(5).fill(east), /at most 4/);
  validateSettings({ 'company.regions': [east, west, { ...east, id: 'north', x: 0, z: -28 }, { ...west, id: 'south', x: 0, z: 28 }] });
});

test('admin settings save and clear locations, audit only changed keys and leave the Game day alone', async (t) => {
  const app = await startApp({ env: { RANKED_DEV_LOGIN: '1' } });
  t.after(() => app.close());
  const admin = app.client();
  assert.equal((await admin.post('/api/auth/dev', { email: 'owner@example.com', name: 'Owner', setup: await issueSetupToken(app.db) })).status, 200);
  const path = '/api/admin/settings';
  const read = async () => (await admin.get(path)).data.values;
  const patch = (values) => admin.patch(path, { values });
  const initial = await read();
  assert.equal(initial['company.office'], null);
  assert.deepEqual(initial['company.regions'], []);

  const locations = { 'company.office': { lat: 0, lon: -0.12 }, 'company.regions': [east] };
  const saved = await patch(locations);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.changed, Object.keys(locations));
  assert.deepEqual(await read(), { ...initial, ...locations });
  const [entry] = (await readAudit(app.db)).entries;
  assert.equal(entry.action, 'settings.update');
  assert.deepEqual(entry.details, { keys: Object.keys(locations) });

  const bad = await patch({ 'company.office': null, 'company.regions': [east, east] });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error.fields['company.regions'], /Region 2/);
  assert.deepEqual(await read(), { ...initial, ...locations });

  const moved = { ...east, name: 'Porto', lat: 41.15, lon: -8.61, x: -28 };
  assert.deepEqual((await patch({ 'company.regions': [moved] })).data.changed, ['company.regions']);
  assert.deepEqual((await read())['company.regions'], [moved]);
  assert.equal((await patch({ 'company.office': null, 'company.regions': [] })).status, 200);
  assert.deepEqual(await read(), initial);
});
