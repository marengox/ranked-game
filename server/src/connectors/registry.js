// The connector registry: every subfolder of server/src/connectors with an index.js is a connector (see README.md).
// loadConnectors() imports them once, checks their shape and registers their settings (connectors.<id>.*, including
// connectors.<id>.enabled) and secrets. enabledConnectors() lists the ones an admin turned on.
import { readdir, access } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { registerSettings, readSettings } from '../core/settings.js';
import { registerSecrets } from '../core/secrets.js';
import { field } from './fields.js';

const DIR = fileURLToPath(new URL('.', import.meta.url));
const ORDER = ['github', 'google', 'x', 'linkedin', 'slack'];
const ID = /^[a-z][a-z0-9-]{0,31}$/;

export const settingKey = (id, name) => `connectors.${id}.${name}`;
export const enabledKey = (id) => settingKey(id, 'enabled');

let loading = null;
const registered = new Map();
const extra = [];

function check(connector, folder) {
  if (!connector || typeof connector !== 'object') throw new Error(`connectors/${folder}: index.js must default-export an object`);
  if (connector.id !== folder || !ID.test(connector.id)) throw new Error(`connectors/${folder}: id must equal the folder name`);
  if (!connector.label || typeof connector.health !== 'function') throw new Error(`connectors/${folder}: label and health(ctx) are required`);
  const user = connector.user;
  if (user && !['oauth', 'identity', 'hosted'].includes(user.kind)) throw new Error(`connectors/${folder}: user.kind must be oauth, identity or hosted`);
  if (user?.kind === 'oauth' && (!user.authorizeUrl || !user.tokenUrl)) throw new Error(`connectors/${folder}: user oauth needs authorizeUrl and tokenUrl`);
  if (user?.kind === 'identity' && !user.field) throw new Error(`connectors/${folder}: user identity needs field`);
  if (user?.kind === 'hosted' && (typeof user.link !== 'function' || typeof user.complete !== 'function')) throw new Error(`connectors/${folder}: user hosted needs link(ctx, options) and complete(ctx, payload)`);
}

// Registers a connector's settings and secrets (once per id). Exported for tests that build connectors inline.
export function registerConnector(connector) {
  if (registered.has(connector.id)) return registered.get(connector.id);
  const settings = connector.company?.settings ?? {};
  if ('enabled' in settings) throw new Error(`connectors/${connector.id}: 'enabled' is reserved`);
  registerSettings({
    [enabledKey(connector.id)]: field.boolean({ label: `${connector.label}: enabled` }),
    ...Object.fromEntries(Object.entries(settings).map(([name, def]) => [settingKey(connector.id, name), { ...def, label: def.label ?? name }])),
  });
  registerSecrets(Object.fromEntries(Object.entries(connector.company?.secrets ?? {}).map(([name, def]) => [settingKey(connector.id, name), { label: def.label ?? name }])));
  registered.set(connector.id, connector);
  return connector;
}

async function discover() {
  const entries = await readdir(DIR, { withFileTypes: true });
  const folders = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try { await access(join(DIR, entry.name, 'index.js')); folders.push(entry.name); } catch { /* not a connector */ }
  }
  const rank = (id) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);
  folders.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const list = [];
  for (const folder of folders) {
    const { default: connector } = await import(pathToFileURL(join(DIR, folder, 'index.js')).href);
    check(connector, folder);
    list.push(registerConnector(connector));
  }
  return Object.freeze(list);
}

// Every connector, in display order. Imported once per process.
export async function loadConnectors() {
  loading ??= discover().catch((error) => { loading = null; throw error; });
  const found = await loading;
  return extra.length ? [...found, ...extra.filter((c) => !found.includes(c))] : found;
}

// Adds a connector that is not a folder (tests). Registers its settings and secrets.
export function addConnector(connector) {
  check(connector, connector.id);
  const c = registerConnector(connector);
  if (!extra.includes(c)) extra.push(c);
  return c;
}

export async function getConnector(id) {
  return (await loadConnectors()).find((c) => c.id === id) ?? null;
}

// The connectors whose connectors.<id>.enabled setting is on.
export async function enabledConnectors(db, { settings = null } = {}) {
  const all = await loadConnectors();
  const values = settings ?? (await readSettings(db));
  return all.filter((c) => values[enabledKey(c.id)] === true);
}
