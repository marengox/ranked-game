import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createJob } from '../../src/jobs/scheduler.js';
import { withKick } from '../../src/engine/kick.js';

test('Kicks debounce bursts, record reasons, and close cancels pending work', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let runs = 0; const reasons = [];
  const job = withKick(createJob('sync', async () => ++runs), { log: (event, data) => { if (event === 'ranked_sync_kick') reasons.push(data.reason); } });
  job.kick('one'); job.kick('two'); t.mock.timers.tick(2499); assert.equal(runs, 0);
  t.mock.timers.tick(1); await job.wait(); assert.equal(runs, 1);
  assert.deepEqual(reasons, ['one', 'two']);
  job.kick('three'); job.close(); t.mock.timers.tick(3000); await job.wait(); assert.equal(runs, 1);
});
test('A running pass gets exactly one immediate follow-up; a follow-up can be kicked too', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let runs = 0; let release;
  const job = withKick(createJob('sync', () => { runs++; return new Promise((resolve) => { release = resolve; }); }), { minGapMs: 0 });
  const active = job.run(); await Promise.resolve();
  job.kick('one'); job.kick('two'); t.mock.timers.tick(10000); assert.equal(runs, 1);
  release();
  for (let i = 0; i < 12; i++) await Promise.resolve();
  assert.equal(runs, 2);
  release(); await active; assert.equal(runs, 2);
  assert.equal(job.running, false);
  job.close();
});
test('A failed sync still drains a queued kick', async () => {
  let runs = 0, release;
  const job = withKick(createJob('sync', async () => {
    runs++; if (runs === 1) { await new Promise((resolve) => { release = resolve; }); throw new Error('fake failure'); }
  }), { minGapMs: 0 });
  const active = job.run(); await Promise.resolve(); job.kick('retry'); release(); await active;
  assert.equal(runs, 2); job.close();
});
test('Kicked passes respect the minimum start gap and log all absorbed kicks', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  let runs = 0; const passes = [];
  const job = withKick(createJob('sync', async () => ++runs), { log: (event, data) => { if (event === 'ranked_sync_pass_started') passes.push(data); } });
  job.kick('first'); t.mock.timers.tick(2500); await job.wait();
  assert.equal(runs, 1);
  job.kick('second'); job.kick('third'); t.mock.timers.tick(2500);
  assert.equal(runs, 1);
  job.kick('fourth'); t.mock.timers.tick(17499); assert.equal(runs, 1);
  t.mock.timers.tick(1); await job.wait(); assert.equal(runs, 2);
  assert.deepEqual(passes.map((p) => p.kicks_absorbed), [1, 3]);
  job.close();
});
test('A kick during a running pass waits only the remainder of the start gap', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  let runs = 0, release;
  const job = withKick(createJob('sync', async () => { if (++runs === 1) await new Promise((resolve) => { release = resolve; }); }));
  const active = job.run(); await Promise.resolve();
  t.mock.timers.tick(12000); job.kick('one'); job.kick('two'); release();
  for (let i = 0; i < 12; i++) await Promise.resolve();
  assert.equal(runs, 1);
  t.mock.timers.tick(7999); assert.equal(runs, 1);
  t.mock.timers.tick(1); await active; assert.equal(runs, 2); job.close();
});
test('Shutdown cancels a cooldown without leaving wait hanging', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  let runs = 0;
  const job = withKick(createJob('sync', async () => ++runs));
  await job.run(); job.kick('later'); t.mock.timers.tick(2500);
  job.close(); await job.wait(); t.mock.timers.tick(20000); assert.equal(runs, 1);
});
