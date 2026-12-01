// GitHub reads for the GitHub connector. Works from merged PRs across an org, so new repos count automatically.
// token: a string or an async () => string (a GitHub App installation token is refreshed by the caller).
export const API = 'https://api.github.com';
const failed = (status, path) => Object.assign(new Error(`GitHub request failed (HTTP ${status}): ${path}`), { status, transient: status === 429 || status >= 500 });

export const isBot = (user) => user?.type === 'Bot' || /\[bot\]$/.test(user?.login ?? '');

// "Revert" PRs say which PR they undo: GitHub writes `Reverts owner/repo#12` into the body.
export function revertTarget(title, body, repo) {
  if (!/^revert\b/i.test(title ?? '')) return null;
  const match = /\breverts?\s+(?:([\w.-]+\/[\w.-]+))?#(\d+)/i.exec(body ?? '');
  return match ? `${match[1] ?? repo}#${match[2]}` : null;
}
// Issues a PR says it closes: "fixes #12", "closes owner/repo#3".
export function linkedIssues(body, repo) {
  const found = new Map();
  for (const match of String(body ?? '').matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+(?:([\w.-]+\/[\w.-]+))?#(\d+)/gi)) {
    if (!match[1] || match[1] === repo) found.set(Number(match[2]), Number(match[2]));
  }
  return [...found.values()];
}

// `git revert` writes "This reverts commit <sha>." into the message.
export function revertedSha(message) {
  return /^revert\b/i.test(message ?? '') ? /\bthis reverts commit ([0-9a-f]{7,40})/i.exec(message)?.[1] ?? null : null;
}

// One request reads a stretch of the first-parent line by nesting; the last level only gives the
// next commit's id, which starts the following request.
const FIELDS = 'oid message committedDate author{name email user{login}} associatedPullRequests(first:1){totalCount}';
const BRANCH_FIELDS = 'oid message committedDate author{name email user{login}} parentOids:parents(first:2){nodes{oid}}';
// GitHub caps a query's depth at 25, and each commit here adds two levels.
const CHAIN_DEPTH = 8;
const BRANCH_CHAIN_DEPTH = 10;
const CHAIN = Array.from({ length: CHAIN_DEPTH }).reduce((inner) => `${FIELDS} parents(first:1){totalCount nodes{${inner}}}`, 'oid');
const BRANCH_CHAIN = Array.from({ length: BRANCH_CHAIN_DEPTH }).reduce((inner) => `${BRANCH_FIELDS} firstParent:parents(first:1){totalCount nodes{${inner}}}`, 'oid');
const OID_CHAIN = Array.from({ length: BRANCH_CHAIN_DEPTH }).reduce((inner) => `oid committedDate parents(first:1){nodes{${inner}}}`, 'oid');

const escapeRegExp = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isBackMergeFromBase = (message, baseBranch) => {
  if (!baseBranch) return false;
  const b = escapeRegExp(baseBranch);
  return new RegExp(`^Merge (?:branch|remote-tracking branch) ['"]?(?:origin/)?${b}['"]?(?:\\s|into|$)`, 'i').test(message ?? '')
    || new RegExp(`^Merge ${b}(?:\\b|\\s)`, 'i').test(message ?? '');
};

// Keep hunk boundaries and context but not line numbers: unrelated edits can shift a hunk.
// Missing binary/oversized patches cannot prove a reversal. Never infer one from stats alone.
function patchSides(file) {
  if (!file.patch) return null;
  const old = [], next = [];
  let additions = 0, deletions = 0;
  for (const line of file.patch.split('\n')) {
    if (line.startsWith('@@')) { old.push(null); next.push(null); }
    else if (line.startsWith(' ')) { old.push(line.slice(1)); next.push(line.slice(1)); }
    else if (line.startsWith('+')) { next.push(line.slice(1)); additions++; }
    else if (line.startsWith('-')) { old.push(line.slice(1)); deletions++; }
    else if (line) return null; // unrecognised/partial patch: fail closed
  }
  return additions + deletions && additions === file.additions && deletions === file.deletions
    ? { old: JSON.stringify(old), next: JSON.stringify(next) } : null;
}

export class GitHub {
  constructor({ token, fetch = globalThis.fetch, apiUrl = API }) {
    this.token = token;
    this.fetch = fetch;
    this.api = String(apiUrl || API).replace(/\/$/, '');
    this.graphqlUrl = `${this.api.replace(/\/api\/v3$/, '/api')}/graphql`;
  }
  async auth() {
    const token = typeof this.token === 'function' ? await this.token() : this.token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  }
  async request(path) {
    let response;
    const auth = await this.auth();
    try {
      response = await this.fetch(`${this.api}${path}`, {
        headers: { Accept: 'application/vnd.github+json', ...auth, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'ranked-game' },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (cause) {
      throw Object.assign(new Error(`GitHub request failed (${cause.name || 'network'}): ${path.split('?')[0]}`), { transient: true, cause });
    }
    if (!response.ok) throw failed(response.status, path.split('?')[0]);
    return response.json();
  }
  async paged(path, { maxPages = 30, key } = {}) {
    const items = [];
    for (let page = 1; page <= maxPages; page++) {
      const data = await this.request(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
      const rows = key ? data[key] : data;
      items.push(...rows);
      if (rows.length < 100) break;
    }
    return items;
  }
  // Search exposes only the first 1,000 hits. Prove each inclusive, second-granularity
  // range complete before returning anything to the checkpoint owner.
  async mergedSince(org, since, until) {
    const stamp = (second) => new Date(second * 1000).toISOString().replace('.000Z', 'Z');
    const search = async (start, end) => {
      if (start > end) return [];
      const range = `${stamp(start)}..${stamp(end)}`;
      const q = encodeURIComponent(`org:${org} is:pr is:merged merged:${range}`);
      const items = new Map();
      let total;
      for (let page = 1; ; page++) {
        const data = await this.request(`/search/issues?q=${q}&sort=created&order=asc&per_page=100&page=${page}`);
        if (data.incomplete_results !== false || !Number.isSafeInteger(data.total_count) || data.total_count < 0
            || (page > 1 && data.total_count !== total)) throw new Error(`Incomplete GitHub PR search for ${range}`);
        total = data.total_count;
        if (total > 1000) {
          if (start === end) throw new Error(`GitHub PR search exceeds 1,000 results in one second: ${range}`);
          const mid = Math.floor((start + end) / 2);
          const matches = [...await search(start, mid), ...await search(mid + 1, end)];
          if (matches.length !== total) throw new Error(`Incomplete GitHub PR search for ${range}: expected ${total}, found ${matches.length}`);
          return matches;
        }
        for (const item of data.items) {
          if (!item.pull_request?.merged_at || !item.repository_url || !Number.isSafeInteger(item.number))
            throw new Error(`Invalid GitHub PR search result for ${range}`);
          items.set(`${item.repository_url.toLowerCase()}#${item.number}`, item);
        }
        if (page * 100 >= total) {
          if (items.size !== total) throw new Error(`Incomplete GitHub PR search for ${range}: expected ${total}, found ${items.size}`);
          return [...items.values()];
        }
      }
    };
    const items = await search(Math.floor(Date.parse(since) / 1000), Math.floor(Date.parse(until) / 1000));
    return items.map((item) => ({
      repo: item.repository_url.split('/').slice(-2).join('/'),
      number: item.number,
      title: item.title,
      body: item.body,
      url: item.html_url,
      mergedAt: item.pull_request.merged_at,
      author: item.user?.login ?? '',
      bot: isBot(item.user),
    })).sort((a, b) => a.mergedAt.localeCompare(b.mergedAt));
  }
  async pullRequest(repo, number) {
    const pr = await this.request(`/repos/${repo}/pulls/${number}`);
    return {
      repo, number: pr.number, state: pr.state,
      merged: Boolean(pr.merged_at), mergedAt: pr.merged_at ?? null,
      createdAt: pr.created_at ?? null,
      base: pr.base?.ref ?? null, head: pr.head?.ref ?? null,
      title: pr.title, body: pr.body, url: pr.html_url,
      author: pr.user?.login ?? '', bot: isBot(pr.user),
    };
  }
  async mergedPr(repo, number) {
    const pr = await this.pullRequest(repo, number);
    return pr.mergedAt ? pr : null;
  }
  // A PR description and even a commit message are editable. Require the exact target
  // merge SHA in a revert commit AND the reversing PR's net diff to undo the target.
  async verifiesRevert(repo, number, targetNumber) {
    let target;
    try { target = await this.request(`/repos/${repo}/pulls/${targetNumber}`); }
    catch (error) { if (error.status === 404) return false; throw error; }
    if (!target.merged_at || !/^[a-f0-9]{40}$/i.test(target.merge_commit_sha)) return false;
    const pr = await this.request(`/repos/${repo}/pulls/${number}`);
    if (!pr.merged_at || !pr.base?.ref || pr.base.ref !== target.base?.ref || pr.changed_files !== target.changed_files) return false;
    const commits = await this.paged(`/repos/${repo}/pulls/${number}/commits`);
    if (!commits.some((c) => revertedSha(c.commit?.message)?.toLowerCase() === target.merge_commit_sha.toLowerCase())) return false;
    const [before, after] = await Promise.all([targetNumber, number].map((n) => this.paged(`/repos/${repo}/pulls/${n}/files`)));
    // GitHub caps this endpoint at 3000 files; don't rely on incomplete diffs.
    if (!before.length || before.length !== target.changed_files || before.length !== after.length || after.length >= 3000) return false;
    const undone = new Map(after.map((f) => [f.filename, f]));
    return before.every((f) => {
      const reverse = undone.get(f.previous_filename ?? f.filename);
      if (!reverse || reverse.status !== ({ added: 'removed', removed: 'added', modified: 'modified', renamed: 'renamed' })[f.status]) return false;
      if (f.status === 'renamed' && reverse.previous_filename !== f.filename) return false;
      const forward = patchSides(f), backward = patchSides(reverse);
      return forward && backward && forward.old === backward.next && forward.next === backward.old;
    });
  }
  async mergedBasePrs(repo, base) {
    const pulls = await this.paged(`/repos/${repo}/pulls?state=closed&base=${encodeURIComponent(base)}`);
    return pulls.filter((pr) => pr.merged_at).map((pr) => ({
      number: pr.number, mergedAt: pr.merged_at, mergeCommitSha: pr.merge_commit_sha ?? null,
    }));
  }
  async mergedBaseCommitShas(repo, base, since = null, { concurrency = 6 } = {}) {
    const pulls = await this.mergedBasePrs(repo, base);
    const recent = since ? pulls.filter((p) => p.mergedAt >= since) : pulls;
    const shas = new Set();
    for (const p of pulls) if (p.mergeCommitSha) shas.add(p.mergeCommitSha);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(concurrency, recent.length) }, async () => {
      for (let i = next++; i < recent.length; i = next++) {
        const commits = await this.paged(`/repos/${repo}/pulls/${recent[i].number}/commits`);
        for (const c of commits) if (c.sha) shas.add(c.sha);
      }
    }));
    return shas;
  }
  async activeRepos(org) {
    let repos;
    try { repos = await this.paged(`/orgs/${org}/repos?type=all`); } catch (error) {
      if (error.status !== 404) throw error;
      repos = await this.paged(`/users/${org}/repos?type=owner`); // a personal account instead of an organization
    }
    return repos.filter((r) => !r.archived && !r.fork).map((r) => ({ repo: r.full_name, branch: r.default_branch }));
  }
  async graphql(query, variables) {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await this.fetch(this.graphqlUrl, {
        method: 'POST',
        headers: { Accept: 'application/vnd.github+json', ...(await this.auth()), 'Content-Type': 'application/json', 'User-Agent': 'ranked-game' },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) {
        const body = await response.json();
        if (body.errors?.length) throw new Error(`GitHub GraphQL failed: ${body.errors[0].message}`);
        return body.data;
      }
      lastError = failed(response.status, '/graphql');
      if (response.status < 500) throw lastError;
    }
    throw lastError;
  }
  async defaultBranchOids(repo, since) {
    const [owner, name] = repo.split('/');
    const oids = new Set();
    const sinceMs = new Date(since).getTime();
    let data = await this.graphql(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){defaultBranchRef{target{...on Commit{${OID_CHAIN}}}}}}`, { owner, name });
    let node = data.repository.defaultBranchRef?.target;
    while (node) {
      if (node.committedDate && new Date(node.committedDate).getTime() < sinceMs) break;
      oids.add(node.oid);
      const next = node.parents?.nodes?.[0];
      if (!next) break;
      if (next.parents) { node = next; continue; }
      data = await this.graphql(`query($owner:String!,$name:String!,$oid:GitObjectID!){repository(owner:$owner,name:$name){object(oid:$oid){...on Commit{${OID_CHAIN}}}}}`, { owner, name, oid: next.oid });
      node = data.repository.object;
    }
    return oids;
  }
  // What actually landed on the default branch (or a tracked integration branch): its first-parent line,
  // newest first, back to `since`. Default-branch scans keep only single-parent commits with no PR.
  // Tracked integration-branch scans keep local fold-in merges and direct commits while skipping merged
  // sub-PRs and back-merges from the base branch.
  async directCommits(repo, since, { branch = null, baseBranch = 'main', defaultOids = null, mergedMergeShas = null } = {}) {
    const [owner, name] = repo.split('/');
    const direct = [];
    const sinceMs = new Date(since).getTime();
    const chain = branch ? BRANCH_CHAIN : CHAIN;
    let data = branch
      ? await this.graphql(`query($owner:String!,$name:String!,$ref:String!){repository(owner:$owner,name:$name){ref(qualifiedName:$ref){target{...on Commit{${chain}}}}}}`, { owner, name, ref: `refs/heads/${branch}` })
      : await this.graphql(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){defaultBranchRef{target{...on Commit{${chain}}}}}}`, { owner, name });
    let node = branch ? data.repository.ref?.target : data.repository.defaultBranchRef?.target;
    while (node) {
      if (new Date(node.committedDate).getTime() < sinceMs) break;
      if (branch && defaultOids?.has(node.oid)) break;
      const authorLogin = node.author?.user?.login ?? '';
      const authorEmail = node.author?.email ?? '';
      const bot = /\[bot\]$/.test(authorLogin) || /\[bot\]/.test(node.author?.name ?? '');
      let include = false;
      if (!branch) {
        include = node.parents.totalCount <= 1 && node.associatedPullRequests.totalCount === 0;
      } else {
        const parentNodes = node.parentOids?.nodes ?? [];
        const isMerge = (node.firstParent?.totalCount ?? 0) > 1 || parentNodes.length > 1;
        const backMerge = isMerge && (
          (parentNodes[1]?.oid && defaultOids?.has(parentNodes[1].oid))
          || isBackMergeFromBase(node.message, baseBranch)
        );
        const inMergedSubPr = Boolean(mergedMergeShas?.has(node.oid));
        include = !backMerge && !inMergedSubPr;
      }
      if (include) {
        direct.push({ repo, ...(branch ? { branch } : {}), sha: node.oid, message: node.message, at: node.committedDate, author: authorLogin, email: authorEmail, bot });
      }
      const parentConn = branch ? node.firstParent : node.parents;
      const next = parentConn?.nodes?.[0];
      if (!next) break;
      if (branch ? next.firstParent : next.parents) { node = next; continue; }
      data = await this.graphql(`query($owner:String!,$name:String!,$oid:GitObjectID!){repository(owner:$owner,name:$name){object(oid:$oid){...on Commit{${chain}}}}}`, { owner, name, oid: next.oid });
      node = data.repository.object;
    }
    return direct;
  }
  // The PR a commit belongs to, if any, as "owner/repo#number".
  async prOfCommit(repo, sha, { excludePrNumber = null } = {}) {
    const pulls = await this.request(`/repos/${repo}/commits/${sha}/pulls`);
    const match = pulls.find((p) => p.number !== excludePrNumber);
    return match ? `${repo}#${match.number}` : null;
  }
  // The same shape as prDetails, for a group of direct commits read as one piece of work.
  async commitDetails(repo, shas, title, author, { branch = null, concurrency = 8 } = {}) {
    const commits = new Array(shas.length);
    let next = 0;
    const workers = Math.max(1, Math.min(concurrency, shas.length));
    await Promise.all(Array.from({ length: workers }, async () => {
      for (let i = next++; i < shas.length; i = next++) {
        commits[i] = await this.request(`/repos/${repo}/commits/${shas[i]}`);
      }
    }));
    const files = new Map();
    for (const commit of commits) {
      for (const f of commit.files ?? []) {
        const seen = files.get(f.filename) ?? { filename: f.filename, status: f.status, additions: 0, deletions: 0, changes: 0, patch: '' };
        seen.additions += f.additions; seen.deletions += f.deletions; seen.changes += f.changes;
        if (f.patch) seen.patch = seen.patch ? `${seen.patch}\n${f.patch}` : f.patch;
        files.set(f.filename, seen);
      }
    }
    return {
      repo, number: 0, title, author,
      body: branch
        ? `Direct commits and local fold-in merges landed on integration branch ${branch}, with no individual pull request. Size them as separate pieces of work.`
        : `Direct commits to the default branch, with no pull request. Size them as one piece of work.`,
      commits: commits.map((c) => c.commit.message),
      perCommit: commits.map((c) => ({ sha: c.sha, message: c.commit.message, files: (c.files ?? []).map((f) => ({ filename: f.filename, status: f.status, additions: f.additions, deletions: f.deletions, changes: f.changes, patch: f.patch })) })),
      files: [...files.values()].map((f) => ({ ...f, patch: f.patch || undefined })),
      issues: [],
    };
  }
  // Everything the judge reads about one PR.
  async prDetails(repo, number) {
    const [pr, files, commits] = await Promise.all([
      this.request(`/repos/${repo}/pulls/${number}`),
      this.paged(`/repos/${repo}/pulls/${number}/files`),
      this.paged(`/repos/${repo}/pulls/${number}/commits`),
    ]);
    const issues = await Promise.all(linkedIssues(pr.body, repo).map((n) => this.request(`/repos/${repo}/issues/${n}`).catch(() => null)));
    return {
      repo, number,
      title: pr.title,
      body: pr.body,
      author: pr.user?.login ?? '',
      merged: Boolean(pr.merged_at),
      mergedAt: pr.merged_at ?? null,
      base: pr.base?.ref ?? null,
      totals: { changedFiles: pr.changed_files, additions: pr.additions, deletions: pr.deletions },
      commits: commits.map((c) => c.commit?.message ?? ''),
      files: files.map((f) => ({ filename: f.filename, status: f.status, additions: f.additions, deletions: f.deletions, changes: f.changes, patch: f.patch })),
      issues: issues.filter(Boolean).map((i) => ({ number: i.number, title: i.title, body: i.body })),
    };
  }
}

// The login of a GitHub account by its numeric id (the subject of a GitHub sign-in).
export async function loginOfUserId(github, id) {
  const user = await github.request(`/user/${encodeURIComponent(id)}`);
  if (!user?.login) throw new Error('GitHub has no such user');
  return user.login;
}
