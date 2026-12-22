// Operator commands, run where the app runs (docker compose exec app npm run setup-link).
//   setup-link   prints a new one-time setup link (24 h). Signing in through it makes that person an admin, and the
//                link's wizard can fix the sign-in settings: the way back in when nobody can sign in.
//   seed-demo    fills an empty install with the demo company, Northwind Labs (players Ada, Ben, Cleo and Dev, a
//                season, goals and a few weeks of fictional work). For trials and screenshots; never on real data.
//   held-outreach  lists the outreach and replies held back at an upgrade (docs/upgrades.md), one JSON object per line.
//                Reads only. Each is what the engine's recordAutomatic takes; no message text.
//   fixture      writes the demo board as the game's offline fixture (JSON) to the given path, or prints it.
import { writeFile } from 'node:fs/promises';
import { loadConfig, ConfigError } from './core/config.js';
import { openDatabase } from './core/db.js';
import { migrate } from './core/migrate.js';
import { issueSetupToken, setupUrl } from './core/setup.js';

const [command, arg] = process.argv.slice(2);
const usage = 'Usage: node server/src/cli.js setup-link | seed-demo | held-outreach | fixture [path]';

try {
  if (command === 'fixture') {
    const { demoFixture } = await import('./demo/fixture.js');
    const text = `${JSON.stringify(demoFixture())}\n`;
    if (arg) { await writeFile(arg, text); process.stdout.write(`wrote ${arg}\n`); } else process.stdout.write(text);
    process.exit(0);
  }
  const config = loadConfig();
  if (!['setup-link', 'seed-demo', 'held-outreach'].includes(command)) {
    process.stderr.write(`${usage}\n`);
    process.exit(2);
  }
  const db = await openDatabase(config.databaseUrl);
  await migrate(db);
  if (command === 'seed-demo') {
    const { seedDemo } = await import('./demo/seed.js');
    const result = await seedDemo(db);
    await db.close();
    process.stdout.write(result.seeded ? `Seeded Northwind Labs: ${result.events} events, season ${result.season.start} to ${result.season.end}.\n` : 'The demo company is already there.\n');
  } else if (command === 'held-outreach') {
    const { loadEngine } = await import('./engine/config.js');
    const { heldOutreach } = await import('./admin/logs.js');
    await loadEngine(db);
    const held = await heldOutreach(db);
    await db.close();
    process.stdout.write(held.map((event) => `${JSON.stringify(event)}\n`).join(''));
  } else {
    const link = setupUrl(config.appUrl, await issueSetupToken(db));
    await db.close();
    process.stdout.write(`Setup link (valid 24 hours, earlier unused links are revoked):\n\n  ${link}\n`);
  }
} catch (error) {
  process.stderr.write(`${error instanceof ConfigError ? error.message : error.stack}\n`);
  process.exit(1);
}
