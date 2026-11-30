// server/scripts/google-pubsub.sh: offline by default, and idempotently creates or updates with a fake gcloud.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const script = fileURLToPath(new URL('../../../scripts/google-pubsub.sh', import.meta.url));
test('Pub/Sub setup is offline by default and idempotently creates or updates with a fake gcloud', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'ranked-pubsub-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const log = join(dir, 'calls');
  await writeFile(join(dir, 'gcloud'), `#!/bin/bash
printf '%s\\n' "$*" >> "$GCLOUD_TEST_LOG"
if [[ "$1 $2" == 'projects describe' ]]; then echo 12345; exit 0; fi
if [[ "$*" == *' describe '* ]]; then exit "$GCLOUD_TEST_EXISTS"; fi
exit 0
`, { mode: 0o755 });
  const env = { ...process.env, PATH: dir + ':' + process.env.PATH, PROJECT: 'northwind-ranked', APP_URL: 'https://ranked.northwind.example/', GCLOUD_TEST_LOG: log, GCLOUD_TEST_EXISTS: '1' };
  assert.equal(spawnSync('bash', [script], { env: { ...env, PROJECT: '' }, encoding: 'utf8' }).status, 2, 'PROJECT is required');
  const dry = spawnSync('bash', [script], { env, encoding: 'utf8' });
  assert.equal(dry.status, 0, dry.stderr); assert.match(dry.stdout, /Dry run only/);
  assert.match(dry.stdout, /projects\/northwind-ranked\/topics\/ranked-gmail/);
  await assert.rejects(readFile(log), { code: 'ENOENT' });
  const create = spawnSync('bash', [script, '--apply'], { env, encoding: 'utf8' });
  assert.equal(create.status, 0, create.stderr);
  let calls = await readFile(log, 'utf8');
  assert.match(calls, /pubsub topics create/);
  assert.match(calls, /iam service-accounts create/);
  assert.match(calls, /pubsub subscriptions create/);
  assert.match(calls, /service-12345@gcp-sa-pubsub.iam.gserviceaccount.com/);
  assert.match(calls, /roles\/iam.serviceAccountTokenCreator/);
  assert.match(calls, /gmail-api-push@system.gserviceaccount.com/);
  assert.match(calls, /--push-auth-token-audience=https:\/\/ranked.northwind.example\/hooks\/google\/gmail/);
  assert.match(create.stdout, /ranked-gmail-push@northwind-ranked.iam.gserviceaccount.com/);
  await writeFile(log, '');
  const update = spawnSync('bash', [script, '--apply'], { env: { ...env, GCLOUD_TEST_EXISTS: '0' }, encoding: 'utf8' });
  assert.equal(update.status, 0, update.stderr);
  calls = await readFile(log, 'utf8');
  assert.doesNotMatch(calls, /pubsub topics create|iam service-accounts create|pubsub subscriptions create/);
  assert.match(calls, /pubsub subscriptions modify-push-config/);
  assert.equal(spawnSync('bash', [script, '--unknown'], { env }).status, 2);
});
