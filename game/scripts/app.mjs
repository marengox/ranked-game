// Starts the server for the game's dev server (npm run dev proxies /play/api, /api and /branding to it): the repository's
// trial (PGlite in ./.data/trial, dev sign-in on), built web and game included, on http://localhost:3000.
//   npm run app -w game        (PORT=... to change; the dev server follows RANKED_SERVER)
// Without a running server the game uses its offline fixture, so this is only needed for live data and the tools panel.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const child = spawn('npm', ['run', 'trial'], { cwd: root, stdio: 'inherit', env: process.env });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code) => process.exit(code ?? 0));
