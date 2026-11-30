// GitHub webhooks: X-Hub-Signature-256 over the raw bytes, then only the events that can score: a merged pull request
// (-> 'github:<repo>#<n>') and a push to a default or tracked integration branch (-> 'direct:<repo>[:<branch>]').
import { createHmac, timingSafeEqual } from 'node:crypto';

const fail = (status, message) => Object.assign(new Error(message), { status });
const same = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const REPO_RE = /^[\w.-]+\/[\w.-]+$/;

export const signBody = (raw, secret) => 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');

export function parseGitHubHook(raw, headers, secret, { isTrackedBranch = null } = {}) {
  if (!secret) throw fail(503, 'GitHub webhook secret is not configured');
  if (!same(headers['x-hub-signature-256'], signBody(raw, secret))) throw fail(401, 'Bad GitHub signature');
  let body;
  try { body = JSON.parse(raw); } catch { throw fail(400, 'Invalid JSON'); }
  const event = headers['x-github-event'];
  const repo = body.repository?.full_name ?? null;
  const delivery = typeof headers['x-github-delivery'] === 'string' ? headers['x-github-delivery'] : null;
  if (event === 'pull_request' && body.action === 'closed' && body.pull_request?.merged === true) {
    const number = body.pull_request?.number ?? body.number;
    if (!REPO_RE.test(repo ?? '')) throw fail(400, 'Missing repository identity');
    if (!Number.isSafeInteger(number) || number < 1) throw fail(400, 'Missing PR identity');
    return {
      kind: 'pr_merged', event: 'github:merged', key: `github:${repo}#${number}`, repo, number,
      base: body.pull_request?.base?.ref ?? null, head: body.pull_request?.head?.ref ?? null,
      payload: { repo, number }, delivery,
    };
  }
  if (event === 'push') {
    const ref = typeof body.ref === 'string' ? body.ref : '';
    const branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : null;
    if (!branch) return null;
    const isDefault = Boolean(body.repository?.default_branch && branch === body.repository.default_branch);
    const tracked = !isDefault && Boolean(repo && isTrackedBranch?.(repo, branch));
    if (!isDefault && !tracked) return null;
    if (!REPO_RE.test(repo ?? '')) throw fail(400, 'Missing repository identity');
    return {
      kind: 'branch_push', event: 'github:push', key: isDefault ? `direct:${repo}` : `direct:${repo}:${branch}`,
      repo, branch, isDefault, payload: isDefault ? { repo } : { repo, branch }, delivery,
    };
  }
  return null;
}
