import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES, setRules } from '../../src/engine/rules.js';
import { setup, tweet, xPage } from '../social/harness.js';

test('cached social verdict awards the configured baseline, not the generic impact points', async (t) => {
  const f = await setup(t, { route: () => xPage([tweet(1)]) });
  setRules({ ...RULES, social: { ...RULES.social, post: 2 } });
  t.after(() => setRules());
  await f.sync();
  await f.sync();
  assert.deepEqual((await f.ledger()).map((r) => Number(r.points)), [2]);
  const [[, group]] = Object.entries((await f.state()).groups);
  assert.equal(group.verdict.tier, 'small');
  assert.equal(group.verdict.points, 2);
});
