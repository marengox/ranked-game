// Vite builds the game into dist/, which the server serves at /play/. Dev-only pages (asset gallery, environment
// preview, ...) live in pages/ and are served by the dev server; only index.html ships.
//
// Dev: the game is at http://localhost:5174/play/ and calls its API with relative paths (api/board -> /play/api/board),
// like in production. /play/api, /api (branding) and /branding go to a locally running server: npm run trial (or
// npm run app -w game) on :3000, RANKED_SERVER to change. The server reads the session cookie, so sign in on :3000 first,
// or use the offline fixture. With no server running the proxy answers 502 and the game falls back to its offline fixture.
import { defineConfig } from 'vite';

const target = process.env.RANKED_SERVER || 'http://localhost:3000';

const toServer = () => ({
  target,
  configure(proxy) {
    // No server running: answer 502 so the game falls back to its offline fixture instead of Vite printing a stack.
    proxy.on('error', (error, req, res) => { if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain' }); res.end(`The Ranked server is not running at ${target}`); });
  },
});

export default defineConfig(({ command }) => ({
  root: import.meta.dirname,
  // Built with relative URLs, so the same dist works at /play/ or behind a proxy under any path; the dev server mirrors /play/.
  base: command === 'serve' ? '/play/' : './',
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1600 }, // three.js is most of the bundle (about 1.5 MB, 460 kB gzipped)
  server: { port: 5174, proxy: { '/play/api': toServer(), '/api': toServer(), '/branding': toServer() } },
  preview: { port: 5174 },
}));
