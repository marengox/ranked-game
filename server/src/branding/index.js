// Branding: product name, accent colour, and the uploaded logo and favicon (the assets table).
// Uploads are raw request bodies with an image Content-Type (see api/branding.js); the type must match the file's bytes.
import { createHash } from 'node:crypto';
import { audit } from '../core/audit.js';
import { readSettings, registerSettings, validators } from '../core/settings.js';
import { checkSvg } from './svg.js';

export const DEFAULT_ACCENT = '#4f46e5';
export const DEFAULT_PRODUCT_NAME = 'Ranked';

const hexColor = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? null : 'must be a colour like #4f46e5');
// Where the product name in the game's top bar leads: empty = this app's own home (/), else an http(s) address such as
// the company's intranet. Never any other scheme, so it cannot become a javascript: link.
const homeUrl = (v) => {
  if (v === '') return null;
  if (typeof v !== 'string' || v.length > 300) return 'must be an http(s) address, or empty';
  try { const u = new URL(v); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? null : 'must be an http(s) address, or empty'; }
  catch { return 'must be an http(s) address, or empty'; }
};

registerSettings({
  'branding.productName': { default: DEFAULT_PRODUCT_NAME, validate: validators.text(40, { required: true }), label: 'Product name' },
  'branding.accentColor': { default: DEFAULT_ACCENT, validate: hexColor, label: 'Accent colour' },
  'branding.homeUrl': { default: '', validate: homeUrl, label: 'Back link' },
});

export const TYPES = {
  png: 'image/png',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  webp: 'image/webp',
};
const ALIASES = { 'image/vnd.microsoft.icon': 'image/x-icon' };

// Slot name -> what it accepts.
export const SLOTS = {
  logo: { maxBytes: 1024 * 1024, types: ['png', 'svg', 'webp'], label: 'Logo' },
  favicon: { maxBytes: 256 * 1024, types: ['png', 'svg', 'ico', 'webp'], label: 'Favicon' },
};

export class AssetError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// What the bytes are, by their signature.
export function sniff(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 6 && buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0 && (buf[4] | buf[5]) !== 0) return 'ico';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  const head = buf.subarray(0, 1024).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head)) return 'svg';
  return null;
}

// Throws AssetError unless buf is an acceptable file for the slot, declared as contentType. Returns the stored type.
export function validateAsset(slot, contentType, buf) {
  const def = SLOTS[slot];
  if (!def) throw new AssetError(404, 'not_found', 'No such branding asset');
  const declared = String(contentType ?? '').split(';')[0].trim().toLowerCase();
  const type = ALIASES[declared] ?? declared;
  const allowed = def.types.map((t) => TYPES[t]);
  if (!allowed.includes(type)) throw new AssetError(415, 'unsupported_type', `${def.label} must be ${def.types.map((t) => t.toUpperCase()).join(', ')}`);
  if (!buf.length) throw new AssetError(400, 'empty', 'The file is empty');
  if (buf.length > def.maxBytes) throw new AssetError(413, 'too_large', `${def.label} must be at most ${Math.round(def.maxBytes / 1024)} KB`);
  const kind = sniff(buf);
  if (TYPES[kind] !== type) throw new AssetError(415, 'type_mismatch', `The file is not a valid ${type} image`);
  if (kind === 'svg') {
    const problem = checkSvg(buf);
    if (problem) throw new AssetError(400, 'unsafe_svg', `SVG ${problem}`);
  }
  return type;
}

const toBuffer = (data) => (Buffer.isBuffer(data) ? data : Buffer.from(data));

export async function readAsset(q, slot) {
  const { rows } = await q.query('SELECT name, content_type, data, sha256, size, updated_at FROM assets WHERE name = $1', [slot]);
  return rows[0] ? { ...rows[0], data: toBuffer(rows[0].data) } : null;
}

// Metadata of every slot, without the bytes.
export async function listAssets(q) {
  const { rows } = await q.query(
    'SELECT a.name, a.content_type, a.sha256, a.size, a.updated_at, u.email AS updated_by FROM assets a LEFT JOIN users u ON u.id = a.updated_by',
  );
  return Object.fromEntries(Object.keys(SLOTS).map((slot) => {
    const r = rows.find((x) => x.name === slot);
    return [slot, r ? { contentType: r.content_type, sha256: r.sha256, size: r.size, updatedAt: r.updated_at, updatedBy: r.updated_by } : null];
  }));
}

export async function putAsset(db, slot, contentType, buf, actor) {
  const type = validateAsset(slot, contentType, buf);
  const hash = createHash('sha256').update(buf).digest('hex');
  await db.tx(async (t) => {
    await t.query(
      `INSERT INTO assets (name, content_type, data, sha256, size, updated_by) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (name) DO UPDATE SET content_type = EXCLUDED.content_type, data = EXCLUDED.data, sha256 = EXCLUDED.sha256,
         size = EXCLUDED.size, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [slot, type, buf, hash, buf.length, actor?.id ?? null],
    );
    await audit(t, actor, 'branding.upload', slot, { contentType: type, size: buf.length, sha256: hash });
  });
}

export async function deleteAsset(db, slot, actor) {
  if (!SLOTS[slot]) throw new AssetError(404, 'not_found', 'No such branding asset');
  await db.tx(async (t) => {
    const { rows } = await t.query('DELETE FROM assets WHERE name = $1 RETURNING sha256', [slot]);
    if (rows.length) await audit(t, actor, 'branding.remove', slot, { sha256: rows[0].sha256 });
  });
}

const escapeXml = (s) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The built-in mark (a star on the accent colour), used when no logo or favicon is uploaded.
export function defaultMark(accent = DEFAULT_ACCENT) {
  const fill = hexColor(accent) ? DEFAULT_ACCENT : accent;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${escapeXml(fill)}"/>` +
      '<path d="M16 5l3.2 6.6 7.3 1-5.3 5.1 1.3 7.2L16 21.5l-6.5 3.4 1.3-7.2-5.3-5.1 7.3-1z" fill="#fff"/></svg>',
  );
}

// The file served for a slot: the upload, or the default mark.
export async function assetOrDefault(q, slot) {
  const asset = await readAsset(q, slot);
  if (asset) return { contentType: asset.content_type, data: asset.data, sha256: asset.sha256, uploaded: true };
  const settings = await readSettings(q);
  const data = defaultMark(settings['branding.accentColor']);
  return { contentType: TYPES.svg, data, sha256: createHash('sha256').update(data).digest('hex'), uploaded: false };
}

const version = (sha) => sha.slice(0, 16);

// The public branding, read by the sign-in page, the dashboards and the game.
export async function readBranding(q) {
  const settings = await readSettings(q);
  const assets = await listAssets(q);
  const fav = await assetOrDefault(q, 'favicon');
  return {
    productName: settings['branding.productName'],
    companyName: settings['company.name'],
    accentColor: settings['branding.accentColor'],
    homeUrl: settings['branding.homeUrl'] || null,
    logoUrl: assets.logo ? `/branding/logo?v=${version(assets.logo.sha256)}` : null,
    faviconUrl: `/branding/favicon?v=${version(fav.sha256)}`,
  };
}

export { version as assetVersion };
