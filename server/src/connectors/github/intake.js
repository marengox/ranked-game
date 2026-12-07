// GitHub intake: PR ingestion, default-branch direct commits, tracked integration branches (a long-lived branch with
// its own pull request, whose sub-PRs and fold-ins score on their own), sub-PR deduplication, revert extraction, and
// player attribution.
import { revertTarget, revertedSha } from './client.js';
import { PLAYERS } from '../../engine/rules.js';
import { directNumber } from '../../engine/store.js';
import { closeInstant, addWeeks, firstScoredClose, workDay } from '../../engine/weeks.js';

const OVERLAP_DAYS = 2;
const DAY_MS = 86_400_000;

export const historyStart = () => new Date(closeInstant(addWeeks(firstScoredClose(), -1))).toISOString();

export const sinceDate = (stored) => {
  if (!stored) return historyStart();
  return new Date(new Date(stored).getTime() - OVERLAP_DAYS * DAY_MS).toISOString();
};

// "ada=ada-l,ben=benb" → login → player id. Logins are case-insensitive on GitHub.
export function parseLogins(value) {
  const logins = new Map();
  for (const pair of String(value ?? '').split(',')) {
    const [player, login] = pair.split('=').map((part) => part.trim());
    if (player && login) logins.set(login.toLowerCase(), player);
  }
  return logins;
}

// "northwind-labs/app#306,owner/repo#12" (or a list of such entries) → [{ repo, number }].
export function parseIntegrationPrs(value) {
  const seen = new Set();
  const list = [];
  for (const raw of Array.isArray(value) ? value : String(value ?? '').split(',')) {
    const token = raw.trim();
    const match = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(token);
    if (!match) continue;
    const number = Number(match[2]);
    if (!Number.isSafeInteger(number) || number < 1) continue;
    const key = `${match[1].toLowerCase()}#${number}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ repo: match[1], number });
  }
  return list;
}

// GitHub only links a commit to a login when the email is on the account, so emails count too.
export function playerOfCommit(commit, logins) {
  const byLogin = logins.get((commit.author ?? '').toLowerCase());
  if (byLogin) return byLogin;
  const email = (commit.email ?? '').toLowerCase();
  const noreply = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/.exec(email)?.[1];
  if (noreply && logins.get(noreply)) return logins.get(noreply);
  return PLAYERS.find((p) => p.email === email)?.id ?? null;
}

// Pure: commits with no PR → one item per push: the new commits (not in `seen`, the shas an earlier item already
// holds) of one person, in one repo (and branch when non-default), on one work day. Nothing waits for the day to end:
// a push scores as soon as it is read, and a later push the same day is an item of its own. The item's number comes
// from its first commit, so reading the same push again lands on the same row.
export function groupDirectCommits(commits, logins, now, { branch = null, seen = new Set() } = {}) {
  const groups = new Map();
  for (const commit of commits) {
    if (commit.bot || seen.has(commit.sha)) continue;
    const player = playerOfCommit(commit, logins);
    if (!player) continue;
    const { day, week } = workDay(commit.at);
    const commitBranch = commit.branch ?? branch ?? null;
    const key = `${commit.repo}|${commitBranch ?? ''}|${player}|${day}|${week}`;
    const group = groups.get(key) ?? { repo: commit.repo, branch: commitBranch, player, day, week, commits: [] };
    group.commits.push(commit);
    groups.set(key, group);
  }
  return [...groups.values()].map((g) => {
    const ordered = [...g.commits].sort((a, b) => a.at.localeCompare(b.at));
    const last = ordered.at(-1);
    const name = g.repo.split('/')[1];
    const where = g.branch ? `${name} (${g.branch})` : name;
    return {
      repo: g.repo,
      number: directNumber(g.repo, g.player, g.day, g.week, g.branch ?? null, ordered[0].sha),
      branch: g.branch,
      day: g.day,
      week: g.week,
      player: g.player,
      author: last.author || last.email,
      title: ordered.length === 1 ? ordered[0].message.split('\n')[0] : `${ordered.length} direct commits to ${where}, ${g.day}`,
      url: ordered.length === 1
        ? `https://github.com/${g.repo}/commit/${last.sha}`
        : `https://github.com/${g.repo}/commits/${encodeURIComponent(g.branch || '')}?author=${encodeURIComponent(last.author)}&since=${g.day}T00:00:00Z&until=${g.day}T23:59:59Z`.replace('/commits/?', '/commits?'),
      mergedAt: last.at,
      isRevert: false,
      reverts: null,
      commits: ordered.map((c) => c.sha),
    };
  });
}

// repos: optional allow-list of "owner/name" inside org (empty: every repository of org).
export function createGitHubIntake({ store, github, org, logins, integrationPrs = [], repos = [], now = () => new Date(), log = () => {} }) {
  const trackedByRef = new Map();
  const trackedList = (Array.isArray(integrationPrs) && integrationPrs.every((t) => typeof t === 'object')) ? integrationPrs : parseIntegrationPrs(integrationPrs);
  const integrationKeys = new Set(trackedList.map((t) => `${t.repo.toLowerCase()}#${t.number}`));
  const isIntegrationPr = (repo, number) => integrationKeys.has(`${String(repo).toLowerCase()}#${number}`);
  const allowed = new Set((repos ?? []).map((r) => String(r).toLowerCase()));
  const inOrg = (repo) => String(repo ?? '').split('/')[0].toLowerCase() === String(org ?? '').toLowerCase()
    && (!allowed.size || allowed.has(String(repo).toLowerCase()));

  const cacheTarget = async (target) => {
    trackedByRef.set(`${target.repo.toLowerCase()}#${target.number}`, target);
    if (store?.setState) await store.setState(`integration_pr:${target.repo}#${target.number}`, JSON.stringify(target)).catch(() => {});
    return target;
  };

  async function resolveIntegrationPr(entry, { refresh = true } = {}) {
    const key = `${entry.repo.toLowerCase()}#${entry.number}`;
    const mem = trackedByRef.get(key);
    if (mem && !refresh) return mem;
    if (!refresh && store?.getState) {
      const stored = await store.getState(`integration_pr:${entry.repo}#${entry.number}`);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          trackedByRef.set(key, parsed);
          return parsed;
        } catch {}
      }
    }
    if (!github?.pullRequest) return mem ?? null;
    const pr = await github.pullRequest(entry.repo, entry.number);
    if (!pr?.head) return mem ?? null;
    return cacheTarget({
      repo: entry.repo,
      number: entry.number,
      branch: pr.head,
      base: pr.base ?? 'main',
      state: pr.state ?? (pr.mergedAt ? 'closed' : 'open'),
      mergedAt: pr.mergedAt ?? null,
      createdAt: pr.createdAt ?? null,
    });
  }

  async function primeBranches({ refresh = false } = {}) {
    const resolved = [];
    for (const entry of trackedList) {
      if (!inOrg(entry.repo)) continue;
      try {
        const target = await resolveIntegrationPr(entry, { refresh });
        if (target) resolved.push(target);
      } catch (error) {
        log('ranked_integration_pr_resolve_failed', { repo: entry.repo, number: entry.number, error: error.message });
      }
    }
    return resolved;
  }

  function isTrackedBranch(repo, branch) {
    if (!repo || !branch) return false;
    const targetRepo = String(repo).toLowerCase();
    for (const target of trackedByRef.values()) {
      if (target.repo.toLowerCase() === targetRepo && target.branch === branch && target.state === 'open') return true;
    }
    return false;
  }

  async function recordPr(pr) {
    if (pr.bot) return { skipped: true, isRevert: false, isIntegration: false, counted: false };
    let target = null;
    const candidate = revertTarget(pr.title, pr.body, pr.repo);
    if (candidate) {
      const [repo, id] = candidate.split('#');
      const number = Number(id);
      if (repo.toLowerCase() === pr.repo.toLowerCase() && Number.isSafeInteger(number) && number > 0 && number !== pr.number
          && await github.verifiesRevert(pr.repo, pr.number, number)) target = `${pr.repo}#${number}`;
    }
    const player = logins.get((pr.author ?? '').toLowerCase());
    if (isIntegrationPr(pr.repo, pr.number) && !target) {
      if (player) {
        await store.markIntegrationPr({
          repo: pr.repo, number: pr.number, player, author: pr.author,
          title: pr.title, url: pr.url, mergedAt: pr.mergedAt, branch: pr.head ?? null,
        });
      }
      return { skipped: !player, isRevert: false, isIntegration: true, counted: false, revert: null };
    }
    if (player) {
      await store.upsertPr({ ...pr, player, isRevert: Boolean(target), reverts: target, branch: pr.base ?? null, workKind: 'pr' });
    }
    return { skipped: !player, isRevert: Boolean(target), isIntegration: false, counted: Boolean(player && !target), revert: target ? { target, revert: pr } : null };
  }

  async function ingestMergedPr({ repo, number }) {
    if (!inOrg(repo)) return { skipped: 'outside org' };
    const pr = await github.mergedPr(repo, number);
    if (!pr || pr.bot) return { skipped: 'not a merged human PR' };
    return recordPr(pr);
  }

  async function reconcilePrs() {
    const since = sinceDate(await store.getState('prs_synced_at'));
    const until = new Date(now()).toISOString();
    const prs = (await github.mergedSince(org, since, until)).filter((pr) => inOrg(pr.repo));
    let added = 0;
    const reverts = [];
    for (const pr of prs) {
      const outcome = await recordPr(pr);
      if (outcome.revert) reverts.push(outcome.revert);
      if (!outcome.skipped && !outcome.isIntegration) added += 1;
    }
    await store.setState('prs_synced_at', until);
    return { seen: prs.length, added, reverts };
  }

  async function scanBranchCommits({ repos, branch = null, baseBranch = 'main', integrationPrNumber = null, createdAt = null, stateKey, defaultOidsCache }) {
    const stored = await store.getState(stateKey);
    let since = sinceDate(stored);
    if (!stored && createdAt && createdAt > since) since = createdAt;
    const candidates = [], reverts = [];
    for (const { repo } of repos) {
      const mergedMergeShas = branch
        ? github.mergedBaseCommitShas
          ? await github.mergedBaseCommitShas(repo, branch, since)
          : github.mergedBasePrs
            ? new Set((await github.mergedBasePrs(repo, branch)).map((p) => p.mergeCommitSha).filter(Boolean))
            : null
        : null;
      let defaultOids = null;
      if (branch && github.defaultBranchOids) {
        if (!defaultOidsCache.has(repo)) defaultOidsCache.set(repo, await github.defaultBranchOids(repo, since));
        defaultOids = defaultOidsCache.get(repo);
      }
      const commits = await github.directCommits(repo, since, branch ? { branch, baseBranch, integrationPrNumber, defaultOids, mergedMergeShas } : {});
      for (const commit of commits) {
        if (commit.bot || !playerOfCommit(commit, logins)) continue;
        const reverted = revertedSha(commit.message);
        if (reverted) {
          const target = await github.prOfCommit(repo, reverted, integrationPrNumber ? { excludePrNumber: integrationPrNumber } : {});
          if (target) reverts.push({ target, revert: { repo, number: commit.sha.slice(0, 9), mergedAt: commit.at } });
          continue; // A revert earns nothing itself.
        }
        candidates.push(commit);
      }
    }
    const seen = store.groupedShas ? await store.groupedShas(candidates.map((c) => c.sha)) : new Set();
    const groups = groupDirectCommits(candidates, logins, now(), { branch, seen });
    for (const group of groups) {
      if (store.upsertDirectGroup) await store.upsertDirectGroup(group);
      else await store.upsertPr({ ...group, workKind: 'direct_group' });
    }
    await store.setState(stateKey, new Date(now()).toISOString());
    return { commits: candidates.length, groups: groups.length, reverts };
  }

  async function reconcileDirect({ repo: targetRepo = null, branch: targetBranch = null } = {}) {
    if (targetRepo && !inOrg(targetRepo)) return { commits: 0, groups: 0, reverts: [] };
    const defaultOidsCache = new Map();
    let totalCommits = 0, totalGroups = 0;
    const allReverts = [];
    const mergeScan = (r) => { totalCommits += r.commits; totalGroups += r.groups; allReverts.push(...r.reverts); };

    if (targetBranch) {
      const targets = await primeBranches({ refresh: true });
      const match = targets.find((t) => t.repo === targetRepo && t.branch === targetBranch);
      if (!match) return { commits: 0, groups: 0, reverts: [] };
      mergeScan(await scanBranchCommits({
        repos: [{ repo: match.repo }],
        branch: match.branch,
        baseBranch: match.base,
        integrationPrNumber: match.number,
        createdAt: match.createdAt,
        stateKey: `commits_synced_at:${match.repo}:${match.branch}`,
        defaultOidsCache,
      }));
      return { commits: totalCommits, groups: totalGroups, reverts: allReverts };
    }

    const scanned = targetRepo ? [{ repo: targetRepo }] : (await github.activeRepos(org)).filter((r) => inOrg(r.repo));
    mergeScan(await scanBranchCommits({
      repos: scanned,
      stateKey: targetRepo ? `commits_synced_at:${targetRepo}` : 'commits_synced_at',
      defaultOidsCache,
    }));

    if (!targetRepo && trackedList.length) {
      const targets = await primeBranches({ refresh: true });
      for (const target of targets) {
        const stateKey = `commits_synced_at:${target.repo}:${target.branch}`;
        const stored = await store.getState(stateKey);
        if (target.state !== 'open') {
          if (!target.mergedAt) continue;
          if (stored && new Date(stored).getTime() > new Date(target.mergedAt).getTime() + OVERLAP_DAYS * DAY_MS) continue;
        }
        mergeScan(await scanBranchCommits({
          repos: [{ repo: target.repo }],
          branch: target.branch,
          baseBranch: target.base,
          integrationPrNumber: target.number,
          createdAt: target.createdAt,
          stateKey,
          defaultOidsCache,
        }));
      }
    }

    return { commits: totalCommits, groups: totalGroups, reverts: allReverts };
  }

  return {
    primeBranches,
    isTrackedBranch,
    isIntegrationPr,
    ingestMergedPr,
    reconcilePrs,
    reconcileDirect,
  };
}
