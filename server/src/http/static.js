// Serves a built Vite app: the web app (web/dist) at / and the game (game/dist) at /play/. Paths without a file extension fall
// back to index.html (client-side routes). Files under assets/ are content-hashed, so they are cached forever; the rest is no-cache.
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

export function createStatic(root, { notBuilt = 'The web app is not built. Run: npm run build' } = {}) {
  const base = normalize(root + sep);
  return async function serve(pathname, res, headers) {
    let rel;
    try { rel = decodeURIComponent(pathname); } catch { return false; }
    const file = normalize(join(base, rel));
    if (!file.startsWith(base)) return false;
    const hasExt = Boolean(extname(file));
    const target = hasExt ? file : join(base, 'index.html');
    try {
      if (!(await stat(target)).isFile()) return false;
    } catch {
      if (hasExt) return false;
      res.writeHead(503, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(notBuilt);
      return true;
    }
    const immutable = target.includes(`${sep}assets${sep}`);
    res.writeHead(200, {
      ...headers,
      'Content-Type': TYPES[extname(target)] ?? 'application/octet-stream',
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(await readFile(target));
    return true;
  };
}
