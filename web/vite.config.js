// Dev: Vite serves the web app on :5173 and proxies the API and OAuth routes to the server on :3000
// (npm run trial in another terminal, or npm start with your own env).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const target = process.env.RANKED_SERVER || 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': target, '/auth': target, '/branding': target } },
  build: { outDir: 'dist', emptyOutDir: true },
});
