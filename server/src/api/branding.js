// Branding routes. Public: GET /api/branding and the files at /branding/logo and /branding/favicon (the sign-in page
// and the game need them before anyone signs in). Admin: upload and remove the files; the product name and accent
// colour are ordinary settings (PATCH /api/admin/settings).
//
// Upload format: PUT /api/admin/branding/:slot with the file as the raw request body and its image type as the
// Content-Type (image/png, image/svg+xml, image/x-icon or image/webp). No base64, no multipart.
import { HttpError, readBody, SECURITY_HEADERS } from '../http/util.js';
import { AssetError, SLOTS, assetOrDefault, assetVersion, deleteAsset, listAssets, putAsset, readBranding } from '../branding/index.js';

const ASSET_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";

async function adminView(db) {
  return { branding: await readBranding(db), assets: await listAssets(db), limits: Object.fromEntries(Object.entries(SLOTS).map(([k, v]) => [k, { maxBytes: v.maxBytes, types: v.types }])) };
}

const rethrow = (error) => {
  if (error instanceof AssetError) throw new HttpError(error.status, error.code, error.message);
  throw error;
};

const serveAsset = (slot) => async (ctx) => {
  const asset = await assetOrDefault(ctx.db, slot);
  const etag = `"${asset.sha256}"`;
  // A URL carrying the current version (?v=, as /api/branding hands out) never changes; anything else revalidates.
  const pinned = ctx.url.searchParams.get('v') === assetVersion(asset.sha256);
  const headers = {
    ...SECURITY_HEADERS,
    'Content-Security-Policy': ASSET_CSP,
    ETag: etag,
    'Cache-Control': pinned ? 'public, max-age=31536000, immutable' : 'public, no-cache',
  };
  const match = String(ctx.req.headers['if-none-match'] ?? '').split(',').map((s) => s.trim().replace(/^W\//, ''));
  if (match.includes(etag) || match.includes('*')) {
    ctx.res.writeHead(304, headers);
    ctx.res.end();
    return;
  }
  ctx.res.writeHead(200, { ...headers, 'Content-Type': asset.contentType, 'Content-Length': asset.data.length });
  ctx.res.end(ctx.req.method === 'HEAD' ? undefined : asset.data);
};

export const brandingRoutes = [
  { method: 'GET', path: '/api/branding', auth: 'none', handler: (ctx) => readBranding(ctx.db) },
  { method: 'GET', path: '/branding/logo', auth: 'none', handler: serveAsset('logo') },
  { method: 'GET', path: '/branding/favicon', auth: 'none', handler: serveAsset('favicon') },
  { method: 'GET', path: '/api/admin/branding', auth: 'admin', handler: (ctx) => adminView(ctx.db) },
  {
    method: 'PUT', path: '/api/admin/branding/:slot', auth: 'admin',
    async handler(ctx) {
      const def = SLOTS[ctx.params.slot];
      if (!def) throw new HttpError(404, 'not_found', 'No such branding asset');
      const tooLarge = () => new HttpError(413, 'too_large', `${def.label} must be at most ${Math.round(def.maxBytes / 1024)} KB`);
      if (Number(ctx.req.headers['content-length']) > def.maxBytes) throw tooLarge();
      const body = await readBody(ctx.req, def.maxBytes).catch((error) => {
        if (error instanceof HttpError && error.status === 413) throw tooLarge();
        throw error;
      });
      await putAsset(ctx.db, ctx.params.slot, ctx.req.headers['content-type'], body, ctx.user).catch(rethrow);
      return adminView(ctx.db);
    },
  },
  {
    method: 'DELETE', path: '/api/admin/branding/:slot', auth: 'admin',
    async handler(ctx) {
      await deleteAsset(ctx.db, ctx.params.slot, ctx.user).catch(rethrow);
      return adminView(ctx.db);
    },
  },
];
