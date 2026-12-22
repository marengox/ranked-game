// Typed company settings stored in Postgres. Each key has a default and a validator; writes are versioned
// (settings_history) and audited. Later phases add their keys here (seasons, rules, AI, connectors, branding).
import { audit } from './audit.js';

export class ValidationError extends Error {
  constructor(errors) {
    super(Object.entries(errors).map(([k, v]) => `${k}: ${v}`).join('; '));
    this.errors = errors;
  }
}

const text = (max, { required = false } = {}) => (v) => {
  if (typeof v !== 'string') return 'must be text';
  if (required && !v.trim()) return 'is required';
  return v.length > max ? `must be at most ${max} characters` : null;
};
const oneOf = (values) => (v) => (values.includes(v) ? null : `must be one of ${values.join(', ')}`);
const timezone = (v) => {
  if (typeof v !== 'string' || !v) return 'must be a time zone';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: v });
    return null;
  } catch {
    return 'is not a known time zone';
  }
};
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const weekClose = (v) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'must be { day, time }';
  if (!DAYS.includes(v.day)) return `day must be one of ${DAYS.join(', ')}`;
  // 24:00 is the end of the day: days run midnight to midnight and the week closes as its last day ends.
  if (!/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(v.time ?? '')) return 'time must be HH:MM (24 h), or 24:00 for the end of the day';
  return Object.keys(v).every((k) => k === 'day' || k === 'time') ? null : 'only day and time are allowed';
};
const listOf = (check, max) => (v) => {
  if (!Array.isArray(v)) return 'must be a list';
  if (v.length > max) return `must have at most ${max} entries`;
  if (new Set(v).size !== v.length) return 'must not repeat entries';
  const bad = v.find((x) => !check(x));
  return bad === undefined ? null : `has an invalid entry: ${String(bad).slice(0, 80)}`;
};
const DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const LOGIN_PROVIDERS = ['google', 'github'];

// The registry. Feature modules add their keys with registerSettings() at import time.
export const SETTINGS = {
  'company.name': { default: '', validate: text(120, { required: true }), label: 'Company name' },
  'company.description': { default: '', validate: text(4000), label: 'What the company does (given to the judges)' },
  'company.timezone': { default: 'UTC', validate: timezone, label: 'Time zone' },
  'company.weekClose': { default: { day: 'friday', time: '17:00' }, validate: weekClose, label: 'Week closes' },
  'auth.providers': { default: [], validate: listOf((p) => LOGIN_PROVIDERS.includes(p), LOGIN_PROVIDERS.length), label: 'Sign-in providers' },
  'auth.google.clientId': { default: '', validate: text(300), label: 'Google OAuth client ID' },
  'auth.github.clientId': { default: '', validate: text(300), label: 'GitHub OAuth client ID' },
  'access.allowedDomains': { default: [], validate: listOf((d) => typeof d === 'string' && DOMAIN.test(d), 50), label: 'Domains anyone can sign in from' },
  'company.otherDomains': { default: [], validate: listOf((d) => typeof d === 'string' && DOMAIN.test(d), 50), label: 'Other email domains that are ours (old domains, notetakers): team, never credited, no sign-in' },
  'access.defaultRole': { default: 'member', validate: oneOf(['member', 'admin']), label: 'Role for people who join by domain' },
};

// Adds settings keys owned by a feature module: { key: { default, validate(value) -> null | problem, label } }.
export function registerSettings(defs) {
  for (const [key, def] of Object.entries(defs)) {
    if (SETTINGS[key]) throw new Error(`setting ${key} is already registered`);
    if (typeof def.validate !== 'function' || !('default' in def)) throw new Error(`setting ${key} needs default and validate`);
    if (def.validate(def.default)) throw new Error(`setting ${key}: default fails its own validator`);
    SETTINGS[key] = def;
  }
}

// Validators for feature modules.
export const validators = { text, oneOf, timezone, listOf };

export function validateSettings(patch) {
  const errors = {};
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new ValidationError({ settings: 'must be an object' });
  for (const [key, value] of Object.entries(patch)) {
    const def = SETTINGS[key];
    if (!def) errors[key] = 'is not a setting';
    else {
      const problem = def.validate(value);
      if (problem) errors[key] = problem;
    }
  }
  if (Object.keys(errors).length) throw new ValidationError(errors);
}

export async function readSettings(q) {
  const { rows } = await q.query('SELECT key, value FROM settings');
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(Object.entries(SETTINGS).map(([key, def]) => [key, key in stored ? stored[key] : structuredClone(def.default)]));
}

// Applies a patch of settings in one transaction. Unchanged values are skipped. Returns the keys that changed.
export async function updateSettings(db, patch, actor, validateResult) {
  validateSettings(patch);
  return db.tx(async (t) => {
    const current = await readSettings(t);
    const changed = [];
    for (const [key, value] of Object.entries(patch)) {
      if (JSON.stringify(current[key]) === JSON.stringify(value)) continue;
      const json = JSON.stringify(value);
      const { rows } = await t.query(
        `INSERT INTO settings (key, value, updated_by) VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, version = settings.version + 1, updated_at = now(), updated_by = EXCLUDED.updated_by
         RETURNING version`,
        [key, json, actor?.id ?? null],
      );
      await t.query('INSERT INTO settings_history (key, value, version, changed_by) VALUES ($1, $2, $3, $4)', [key, json, rows[0].version, actor?.id ?? null]);
      changed.push(key);
    }
    if (validateResult) await validateResult(t);
    if (changed.length) await audit(t, actor, 'settings.update', null, { keys: changed });
    return changed;
  });
}

export const settingsSchema = () =>
  Object.fromEntries(Object.entries(SETTINGS).map(([key, def]) => [key, { label: def.label, default: def.default }]));
