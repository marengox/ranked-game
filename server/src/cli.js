// Operator commands, run where the app runs (docker compose exec app npm run setup-link).
//   setup-link   prints a new one-time setup link (24 h). Signing in through it makes that person an admin, and the
//                link's wizard can fix the sign-in settings: the way back in when nobody can sign in.
import { loadConfig, ConfigError } from './core/config.js';
import { openDatabase } from './core/db.js';
import { migrate } from './core/migrate.js';
import { issueSetupToken, setupUrl } from './core/setup.js';

const [command] = process.argv.slice(2);
const usage = 'Usage: node server/src/cli.js setup-link';

try {
  const config = loadConfig();
  if (command !== 'setup-link') {
    process.stderr.write(`${usage}\n`);
    process.exit(2);
  }
  const db = await openDatabase(config.databaseUrl);
  await migrate(db);
  const link = setupUrl(config.appUrl, await issueSetupToken(db));
  await db.close();
  process.stdout.write(`Setup link (valid 24 hours, earlier unused links are revoked):\n\n  ${link}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof ConfigError ? error.message : error.stack}\n`);
  process.exit(1);
}
