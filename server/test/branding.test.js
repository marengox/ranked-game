// Branding: upload validation (types, sizes, SVG checks), public reads with ETag and 304, admin-only writes, audit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueSetupToken } from '../src/core/setup.js';
import { checkSvg } from '../src/branding/svg.js';
import { validateAsset, sniff, AssetError } from '../src/branding/index.js';
import { startApp } from './helpers.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('0000000dIHDR-rest-of-a-tiny-png')]);
const ICO = Buffer.from([0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0, 32, 0]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([20, 0, 0, 0]), Buffer.from('WEBPVP8 tiny-webp-data')]);
const SVG = Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><defs><linearGradient id="g"/></defs><rect width="10" height="10" fill="url(#g)"/><use xlink:href="#g"/></svg>');

const svg = (inner) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${inner}</svg>`);

test('file types are recognised by their bytes', () => {
  assert.equal(sniff(PNG), 'png');
  assert.equal(sniff(ICO), 'ico');
  assert.equal(sniff(WEBP), 'webp');
  assert.equal(sniff(SVG), 'svg');
  assert.equal(sniff(Buffer.from('<!-- c --><svg width="1"></svg>')), 'svg');
  assert.equal(sniff(Buffer.from('GIF89a')), null);
  assert.equal(sniff(Buffer.from('<html><svg></svg></html>')), null);
});

test('uploads are checked: allowed types per slot, declared type matches the bytes, size limits', () => {
  const code = (fn) => { try { fn(); return 'ok'; } catch (e) { assert.ok(e instanceof AssetError); return e.code; } };
  assert.equal(validateAsset('logo', 'image/png', PNG), 'image/png');
  assert.equal(validateAsset('logo', 'image/svg+xml; charset=utf-8', SVG), 'image/svg+xml');
  assert.equal(validateAsset('logo', 'image/webp', WEBP), 'image/webp');
  assert.equal(validateAsset('favicon', 'image/vnd.microsoft.icon', ICO), 'image/x-icon');
  assert.equal(code(() => validateAsset('logo', 'image/x-icon', ICO)), 'unsupported_type');
  assert.equal(code(() => validateAsset('logo', 'image/gif', Buffer.from('GIF89a'))), 'unsupported_type');
  assert.equal(code(() => validateAsset('logo', 'image/png', SVG)), 'type_mismatch');
  assert.equal(code(() => validateAsset('logo', 'image/svg+xml', Buffer.from('<html><script>1</script></html>'))), 'type_mismatch');
  assert.equal(code(() => validateAsset('logo', 'image/png', Buffer.alloc(0))), 'empty');
  const big = (n) => Buffer.concat([PNG, Buffer.alloc(n - PNG.length)]);
  assert.equal(code(() => validateAsset('logo', 'image/png', big(1024 * 1024))), 'ok');
  assert.equal(code(() => validateAsset('logo', 'image/png', big(1024 * 1024 + 1))), 'too_large');
  assert.equal(code(() => validateAsset('favicon', 'image/png', big(256 * 1024 + 1))), 'too_large');
  assert.equal(code(() => validateAsset('banner', 'image/png', PNG)), 'not_found');
});

test('SVGs with scripts, event handlers, external references or foreignObject are refused', () => {
  assert.equal(checkSvg(SVG), null);
  assert.equal(checkSvg(svg('<path d="M0 0h10" style="fill:#fff;stroke-linejoin:round" opacity="0.5"/>')), null);
  const bad = {
    script: '<script>alert(1)</script>',
    nsScript: '<svg:script>alert(1)</svg:script>',
    handler: '<rect width="1" onload="alert(1)"/>',
    handlerNoSpace: '<rect width="1"/onclick="alert(1)"/>',
    jsHref: '<a href="javascript:alert(1)"><rect/></a>',
    externalHref: '<image href="https://tracker.example/x.png"/>',
    externalXlink: '<use xlink:href="other.svg#icon"/>',
    dataHref: '<image href="data:image/svg+xml;base64,PHN2Zz4="/>',
    cssUrl: '<style>rect { fill: url(https://tracker.example/a) }</style>',
    cssImport: '<style>@import "https://tracker.example/a.css";</style>',
    foreignObject: '<foreignObject><div>hi</div></foreignObject>',
    iframe: '<iframe src="#x"/>',
  };
  for (const [name, inner] of Object.entries(bad)) assert.ok(checkSvg(svg(inner)), name);
  assert.ok(checkSvg(Buffer.from('<!DOCTYPE svg [<!ENTITY x "y">]><svg>&x;</svg>')), 'entities');
});

async function admin(app) {
  const c = app.client();
  const token = await issueSetupToken(app.db);
  assert.equal((await c.post('/api/auth/dev', { email: 'ada@northwind.example', setup: token })).status, 200);
  return c;
}

const upload = (app, c, slot, type, body) => fetch(new URL(`/api/admin/branding/${slot}`, app.base), {
  method: 'PUT',
  headers: { 'Content-Type': type, Origin: app.base, Cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ') },
  body,
}).then(async (r) => ({ status: r.status, data: await r.json() }));

test('public branding, uploads, ETag and 304, admin-only writes, audit', async (t) => {
  const app = await startApp({ env: { RANKED_DEV_LOGIN: '1' } });
  t.after(() => app.close());
  const anon = app.client();

  // Defaults, readable without signing in.
  let r = await anon.get('/api/branding');
  assert.equal(r.status, 200);
  assert.equal(r.data.productName, 'Ranked');
  assert.equal(r.data.accentColor, '#4f46e5');
  assert.equal(r.data.logoUrl, null);
  assert.match(r.data.faviconUrl, /^\/branding\/favicon\?v=[0-9a-f]{16}$/);

  // The default mark is served for both files, with an ETag; If-None-Match gives 304.
  r = await anon.get('/branding/logo');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/svg+xml');
  assert.match(r.data, /fill="#4f46e5"/);
  const defaultTag = r.headers.get('etag');
  assert.match(defaultTag, /^"[0-9a-f]{64}"$/);
  assert.equal(r.headers.get('cache-control'), 'public, no-cache');
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
  assert.equal((await anon.request('GET', '/branding/logo', { headers: { 'If-None-Match': defaultTag } })).status, 304);

  // Writes need an admin.
  const ada = await admin(app);
  await ada.post('/api/admin/invites', { email: 'ben@northwind.example' });
  const ben = app.client();
  await ben.post('/api/auth/dev', { email: 'ben@northwind.example' });
  assert.equal((await ben.get('/api/me')).data.user.role, 'member');
  assert.equal((await upload(app, anon, 'logo', 'image/png', PNG)).status, 401);
  assert.equal((await upload(app, ben, 'logo', 'image/png', PNG)).status, 403);
  assert.equal((await ben.del('/api/admin/branding/logo')).status, 403);
  assert.equal((await ben.get('/api/admin/branding')).status, 403);
  assert.equal((await ben.patch('/api/admin/settings', { values: { 'branding.productName': 'Hacked' } })).status, 403);

  // Bad uploads are refused with a reason.
  assert.equal((await upload(app, ada, 'logo', 'image/gif', Buffer.from('GIF89a'))).status, 415);
  r = await upload(app, ada, 'logo', 'image/svg+xml', svg('<rect onload="x()"/>'));
  assert.equal(r.status, 400);
  assert.equal(r.data.error.code, 'unsafe_svg');
  r = await upload(app, ada, 'favicon', 'image/png', Buffer.concat([PNG, Buffer.alloc(256 * 1024)]));
  assert.equal(r.status, 413);
  assert.equal((await upload(app, ada, 'banner', 'image/png', PNG)).status, 404);

  // Ada uploads a logo and a favicon and rebrands.
  r = await upload(app, ada, 'logo', 'image/png', PNG);
  assert.equal(r.status, 200);
  assert.equal(r.data.assets.logo.contentType, 'image/png');
  assert.equal(r.data.assets.logo.size, PNG.length);
  assert.equal(r.data.assets.logo.updatedBy, 'ada@northwind.example');
  assert.equal((await upload(app, ada, 'favicon', 'image/x-icon', ICO)).status, 200);
  assert.equal((await ada.patch('/api/admin/settings', { values: { 'branding.productName': 'Northwind Quest', 'branding.accentColor': '#0f766e' } })).status, 200);
  assert.equal((await ada.patch('/api/admin/settings', { values: { 'branding.accentColor': 'teal' } })).status, 400);
  assert.equal((await ada.patch('/api/admin/settings', { values: { 'branding.productName': ' ' } })).status, 400);
  // The back link: empty (this app's home) or an http(s) address, never another scheme or embedded credentials.
  assert.equal((await ben.patch('/api/admin/settings', { values: { 'branding.homeUrl': 'https://intranet.northwind.example/' } })).status, 403);
  for (const bad of ['javascript:alert(1)', 'intranet', 'ftp://intranet.northwind.example/', 'https://user:pw@intranet.northwind.example/']) {
    assert.equal((await ada.patch('/api/admin/settings', { values: { 'branding.homeUrl': bad } })).status, 400, bad);
  }
  assert.equal((await ada.get('/api/branding')).data.homeUrl, null, 'unset: the game links to its own home');
  assert.equal((await ada.patch('/api/admin/settings', { values: { 'branding.homeUrl': 'https://intranet.northwind.example/' } })).status, 200);
  assert.equal((await ada.get('/api/branding')).data.homeUrl, 'https://intranet.northwind.example/');
  assert.equal((await ada.patch('/api/admin/settings', { values: { 'branding.homeUrl': '' } })).status, 200);
  assert.equal((await ada.get('/api/branding')).data.homeUrl, null);

  r = await anon.get('/api/branding');
  assert.equal(r.data.productName, 'Northwind Quest');
  assert.equal(r.data.accentColor, '#0f766e');
  assert.match(r.data.logoUrl, /^\/branding\/logo\?v=[0-9a-f]{16}$/);

  // The uploaded logo is served as uploaded; its pinned URL is cacheable for good.
  const logo = await fetch(new URL(r.data.logoUrl, app.base));
  assert.equal(logo.status, 200);
  assert.equal(logo.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await logo.arrayBuffer()), PNG);
  assert.equal(logo.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  const tag = logo.headers.get('etag');
  assert.notEqual(tag, defaultTag);
  assert.equal((await anon.request('GET', '/branding/logo', { headers: { 'If-None-Match': `W/${tag}` } })).status, 304);
  assert.equal((await anon.request('GET', '/branding/logo', { headers: { 'If-None-Match': defaultTag } })).status, 200);
  const fav = await anon.get('/branding/favicon');
  assert.equal(fav.headers.get('content-type'), 'image/x-icon');

  // Removing the logo falls back to the default mark, now in the new accent colour.
  r = await ada.del('/api/admin/branding/logo');
  assert.equal(r.data.assets.logo, null);
  assert.equal(r.data.branding.logoUrl, null);
  assert.match((await anon.get('/branding/logo')).data, /fill="#0f766e"/);

  // Every change is in the audit log.
  const entries = (await ada.get('/api/admin/audit')).data.entries;
  const uploads = entries.filter((e) => e.action === 'branding.upload');
  assert.deepEqual(uploads.map((e) => e.target).sort(), ['favicon', 'logo']);
  assert.equal(uploads.find((e) => e.target === 'logo').details.size, PNG.length);
  assert.ok(entries.some((e) => e.action === 'branding.remove' && e.target === 'logo'));
  assert.ok(entries.some((e) => e.action === 'settings.update' && e.details.keys.includes('branding.accentColor')));
});
