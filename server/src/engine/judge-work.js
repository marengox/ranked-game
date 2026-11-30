// Deep judging & revert orchestration module: claims, concurrency limiting,
// direct-commit feature splitting, revert application, and transient retry scheduling.
import { randomUUID } from 'node:crypto';
import { createLimiter, judgeConcurrency } from './concurrency.js';
import { asJudge, impactRuling, persistVerdict } from './judge.js';
import { featureNumber } from './store.js';

export const DEFAULT_OWNER = `${randomUUID()}:${process.pid}`;
const CLAIM_TTL_MS = 20 * 60_000;
export const defaultModelCall = createLimiter(judgeConcurrency());
export const modelCall = defaultModelCall;

export async function parallel(items, work, concurrency = judgeConcurrency()) {
  const results = new Array(items.length);
  let next = 0;
  const errors = [];
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) {
      try { results[i] = await work(items[i], i); } catch (error) { errors.push(error); }
    }
  }));
  if (errors.length) throw errors[0];
  return results;
}

export async function withClaim(store, kind, ref, work, owner = DEFAULT_OWNER) {
  if (!await store.claim(kind, ref, owner, CLAIM_TTL_MS)) {
    throw Object.assign(new Error('Event is being judged elsewhere'), { transient: true });
  }
  try { return await work(); }
  finally { await store.release(kind, ref, owner); }
}

export async function eventVerdict(store, judge, raw, { owner = DEFAULT_OWNER, limiter = defaultModelCall } = {}) {
  const evaluateFn = asJudge(judge)?.evaluateEvent;
  return persistVerdict(store, evaluateFn, raw, { withClaim, owner, limiter });
}

export { impactRuling };

export async function applyReverts({ store, reverts }) {
  let applied = 0;
  for (const { target, revert } of reverts) if (await store.applyRevert(target, revert)) applied += 1;
  return { applied };
}

export function retryResult(results, ingestion = [], now = () => new Date()) {
  const delayed = results.some((r) => r?.waitingCount || r?.failed || r?.error || r?.unread?.length);
  const pending = ingestion.filter((r) => r.pending || r.error);
  const retryAt = Math.max(0, ...pending.map((r) => Number(r.retryAt) || 0));
  return { ...(delayed || pending.length ? { retryAt: new Date(Math.max(retryAt, +new Date(now()) + (delayed ? 60_000 : 20_000))).toISOString() } : {}) };
}

export async function judgeWork({
  store, github, judge, batch = 200, concurrency = judgeConcurrency(),
  limiter = defaultModelCall, owner = DEFAULT_OWNER, log = () => {},
  target = null, directOnly = false, repo = null, branch = null,
}) {
  const j = asJudge(judge);
  const row = target ? await store.getPr(target.repo, target.number) : null;
  const queue = target
    ? (row && row.size === null && !row.is_revert && !row.reverted_at && row.judge_attempts < 5 ? [row] : [])
    : directOnly
      ? await store.unjudgedDirectPrs(batch, repo, 5, branch)
      : await store.unjudgedPrs(batch);
  let judged = 0, failed = 0, waiting, waitingCount = 0;
  await parallel(queue, async (pr) => {
    try {
      if (pr.commits) {
        const details = await github.commitDetails(pr.repo, pr.commits, pr.title, pr.author_login, pr.branch ? { branch: pr.branch } : {});
        const split = await limiter(() => withClaim(store, 'direct_split', `${pr.repo}#${pr.number}`, async () => {
          const splitKey = `direct_split:${pr.repo}#${pr.number}`;
          const cached = await store.getState(splitKey);
          const result = cached ? JSON.parse(cached) : await j.splitDirect(details);
          if (!cached) await store.setState(splitKey, JSON.stringify(result));
          return result;
        }, owner));
        await parallel(split.features, async (feature, i) => {
          const updated = await j.ruleDirectFeature({
            store, feature, ref: `${pr.repo}#${featureNumber(pr.number, i)}`,
            repo: pr.repo, perCommit: details.perCommit.filter((c) => feature.commits.includes(c.sha)),
            withClaim, owner, limiter,
          });
          Object.assign(feature, updated);
        }, concurrency);
        await store.applyFeatures(pr.repo, pr.number, split, featureNumber);
      } else {
        const details = await github.prDetails(pr.repo, pr.number);
        const ref = `${pr.repo}#${pr.number}`;
        const mergedAt = details.mergedAt ?? (pr.merged_at ? new Date(pr.merged_at).toISOString() : null);
        const prEvent = { ...details, merged: details.merged ?? Boolean(mergedAt), ...(mergedAt ? { mergedAt } : {}) };
        const ruling = await j.rulePr({ store, prEvent, ref, title: details.title, withClaim, owner, limiter });
        await store.applyRuling(pr.repo, pr.number, ruling);
      }
      judged += 1;
    } catch (error) {
      if (error.transient) { waiting = error.message; waitingCount += 1; log('ranked_judge_waiting', { error: error.message }); return; }
      failed += 1;
      log('ranked_judge_failed', { repo: pr.repo, number: pr.number, error: error.message });
      await store.recordJudgeFailure(pr.repo, pr.number, error.message.slice(0, 500));
    }
  }, concurrency);
  return { judged, failed, ...(waitingCount ? { waiting, waitingCount } : {}) };
}

export { judgeWork as judgePrs };
