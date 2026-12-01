import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ignore = new URL('../../.dockerignore', import.meta.url);

test('Docker context excludes trial data directories at every depth', async () => {
  assert.ok((await readFile(ignore, 'utf8')).split(/\r?\n/).includes('**/.data'));
});

test('Docker COPY includes server assets but not trial markers', async (t) => {
  if (spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) return t.skip('requires a Docker builder');
  const tmp = await mkdtemp(join(tmpdir(), 'trial-context-'));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const ctx = join(tmp, 'context');
  for (const path of ['.data', 'server/.data']) {
    await mkdir(join(ctx, path), { recursive: true });
    await writeFile(join(ctx, path, 'marker'), 'synthetic');
  }
  await copyFile(ignore, join(ctx, '.dockerignore'));
  await copyFile(new URL('../package.json', import.meta.url), join(ctx, 'server/package.json'));
  await writeFile(join(ctx, 'Dockerfile'), 'FROM scratch\nCOPY . /\n');
  const out = join(tmp, 'image');
  const build = spawnSync('docker', ['build', '--output', `type=local,dest=${out}`, ctx], { encoding: 'utf8' });
  assert.equal(build.status, 0, build.stderr);
  assert.ok(existsSync(join(out, 'server/package.json')));
  for (const path of ['.data', 'server/.data']) {
    assert.ok(!existsSync(join(out, path, 'marker')));
    assert.ok(existsSync(join(ctx, path, 'marker')));
  }
});
