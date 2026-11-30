// Boots Ranked: checks the environment, opens the database, runs migrations, prints a setup link while there is
// no admin, and serves HTTP.
import http from 'node:http';
import { loadConfig, ConfigError } from './core/config.js';
import { createLog } from './core/log.js';
import { openDatabase } from './core/db.js';
import { migrate } from './core/migrate.js';
import { createKeys } from './core/crypto.js';
import { isSetupComplete, issueSetupToken, setupUrl } from './core/setup.js';
import { pruneExpired } from './core/sessions.js';
import { createApp } from './app.js';
import { engineFor } from './engine/service.js';
import { loadConnectors } from './connectors/registry.js';
import { startContextScheduler } from './context/scheduler.js';

const log = createLog();

let config;
try {
  config = loadConfig();
} catch (error) {
  if (error instanceof ConfigError) {
    process.stderr.write(`${error.message}\nSee .env.example and docs/quickstart.md.\n`);
    process.exit(1);
  }
  throw error;
}

const db = await openDatabase(config.databaseUrl);
await migrate(db, { log });
const keys = createKeys(config.secret);
// Connectors register their settings and secrets (connectors.<id>.*) on load.
await loadConnectors();

if (!(await isSetupComplete(db))) {
  const link = setupUrl(config.appUrl, await issueSetupToken(db));
  log('setup_link', { url: link, expires_in: '24h' });
  process.stdout.write(`\n  Ranked is not set up yet. Open this link to start (valid 24 hours):\n\n    ${link}\n\n`);
}

const server = http.createServer(createApp({ db, config, keys, log }));
// The engine's background work: source jobs, publication (grants), live updates, periodic reconcile passes.
const engine = engineFor({ db, keys, log, fetch: globalThis.fetch, config });
await engine.start().catch((error) => log('engine_start_failed', { error: error.stack || error.message }));
server.listen(config.port, config.host, () => log('listening', { url: config.appUrl, port: config.port, database: db.kind, dev_login: config.devLogin }));

const prune = setInterval(() => pruneExpired(db).catch((error) => log('prune_failed', { error: error.message })), 60 * 60 * 1000);
prune.unref();
// URL sources of the judge context are re-fetched on their schedule.
startContextScheduler({ db, keys, log });

const shutdown = (signal) => {
  log('shutting_down', { signal });
  engine.close();
  server.close(async () => {
    await db.close().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 10_000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
