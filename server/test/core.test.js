import { test } from 'node:test';
import { readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createKeys } from '../src/core/crypto.js';
import { loadConfig, ConfigError } from '../src/core/config.js';
import { migrate } from '../src/core/migrate.js';
import { readSettings, updateSettings, ValidationError } from '../src/core/settings.js';
import { putSecret, revealSecret, listSecrets } from '../src/core/secrets.js';
import { freshDb, SECRET } from './helpers.js';

test('secrets round-trip, and tampering, a wrong name or a different APP_SECRET all fail', () => {
  const keys = createKeys(SECRET);
  const box = keys.encrypt('sk-live-123', 'ai.openai.apiKey');
  assert.equal(keys.decrypt(box, 'ai.openai.apiKey'), 'sk-live-123');
  assert.ok(!box.includes('sk-live-123'));
  assert.throws(() => keys.decrypt(box, 'auth.github.clientSecret'));
  const parts = box.split('.');
  parts[2] = Buffer.from('tampered').toString('base64url');
  assert.throws(() => keys.decrypt(parts.join('.'), 'ai.openai.apiKey'));
  assert.throws(() => createKeys(`${SECRET}x`).decrypt(box, 'ai.openai.apiKey'));
});

test('signed tokens verify, expire, and reject forgeries', () => {
  const keys = createKeys(SECRET);
  const token = keys.sign({ a: 1 }, 60_000);
  assert.equal(keys.verify(token).a, 1);
  assert.equal(keys.verify(keys.sign({ a: 1 }, -1)), null);
  assert.equal(keys.verify(`${token.split('.')[0]}.forged`), null);
  assert.equal(createKeys(`${SECRET}x`).verify(token), null);
  assert.equal(keys.verify(undefined), null);
});

test('config: explains every problem at once; dev login only on loopback', () => {
  assert.throws(() => loadConfig({}), (e) => e instanceof ConfigError && e.problems.length === 2);
  assert.throws(() => loadConfig({ APP_URL: 'ftp://x', APP_SECRET: 'short', DATABASE_URL: 'mysql://x' }), (e) => e.problems.length === 3);
  const ok = { APP_SECRET: SECRET, DATABASE_URL: 'postgres://u:p@db/ranked' };
  assert.equal(loadConfig({ ...ok, APP_URL: 'https://ranked.example.com/' }).appUrl, 'https://ranked.example.com');
  assert.equal(loadConfig({ ...ok, APP_URL: 'https://ranked.example.com' }).secure, true);
  assert.throws(() => loadConfig({ ...ok, APP_URL: 'https://ranked.example.com', RANKED_DEV_LOGIN: '1' }), ConfigError);
  const trial = { ...ok, RANKED_DEV_LOGIN: '1' };
  assert.equal(loadConfig(trial).host, '127.0.0.1');
  assert.equal(loadConfig({ ...trial, HOST: '127.0.0.2' }).host, '127.0.0.2');
  assert.equal(loadConfig({ ...trial, HOST: '::1', APP_URL: 'http://[::1]:3000' }).host, '::1');
  for (const HOST of ['0.0.0.0', '::', '192.0.2.1', 'trial.example']) {
    assert.throws(() => loadConfig({ ...trial, HOST }), /loopback HOST/);
  }
  assert.equal(loadConfig(ok).host, '0.0.0.0');
});

test('migrations are idempotent', async () => {
  const db = await freshDb();
  assert.deepEqual(await migrate(db), []);
  const { rows } = await db.query('SELECT version FROM schema_migrations');
  const files = (await readdir(new URL('../migrations/', import.meta.url))).filter((f) => f.endsWith('.sql')).map((f) => f.slice(0, -4)).sort();
  assert.equal(files[0], '001_core');
  assert.deepEqual(rows.map((r) => r.version).sort(), files);
  await db.close();
});

test('settings: defaults, validation, versioned history, audit, no-op writes skipped', async () => {
  const db = await freshDb();
  const actor = { id: null, email: 'test' };
  assert.equal((await readSettings(db))['company.timezone'], 'UTC');
  await assert.rejects(updateSettings(db, { 'company.timezone': 'Mars/Olympus', nope: 1, 'company.name': '' }, actor), (e) => {
    assert.ok(e instanceof ValidationError);
    assert.deepEqual(Object.keys(e.errors).sort(), ['company.name', 'company.timezone', 'nope']);
    return true;
  });
  assert.deepEqual(await updateSettings(db, { 'company.name': 'Acme', 'company.timezone': 'Europe/London' }, actor), ['company.name', 'company.timezone']);
  assert.deepEqual(await updateSettings(db, { 'company.name': 'Acme' }, actor), []);
  await updateSettings(db, { 'company.name': 'Acme Inc' }, actor);
  const s = await readSettings(db);
  assert.equal(s['company.name'], 'Acme Inc');
  const hist = (await db.query("SELECT version, value FROM settings_history WHERE key = 'company.name' ORDER BY version")).rows;
  assert.deepEqual(hist.map((h) => [h.version, h.value]), [[1, 'Acme'], [2, 'Acme Inc']]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM audit_log WHERE action = 'settings.update'")).rows[0].n, 2);
  await assert.rejects(updateSettings(db, { 'company.weekClose': { day: 'friday', time: '25:00' } }, actor), ValidationError);
  await assert.rejects(updateSettings(db, { 'access.allowedDomains': ['acme.com', 'not a domain'] }, actor), ValidationError);
  await db.close();
});

test('secrets: stored encrypted, listed without values', async () => {
  const db = await freshDb();
  const keys = createKeys(SECRET);
  await putSecret(db, keys, 'auth.google.clientSecret', '  GOCSPX-abc  ', null);
  const raw = (await db.query('SELECT ciphertext FROM secrets')).rows[0].ciphertext;
  assert.ok(!raw.includes('GOCSPX'));
  assert.equal(await revealSecret(db, keys, 'auth.google.clientSecret'), 'GOCSPX-abc');
  const listed = await listSecrets(db);
  assert.ok(!JSON.stringify(listed).includes('GOCSPX'));
  assert.equal(listed.find((s) => s.name === 'auth.google.clientSecret').set, true);
  await assert.rejects(putSecret(db, keys, 'not.a.secret', 'x', null), ValidationError);
  await db.close();
});
