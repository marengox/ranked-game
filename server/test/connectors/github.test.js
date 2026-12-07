// The GitHub connector's client, intake and webhook parsing (ported from the original sources, integration-branch and
// hooks tests). The test company: cleo, ben and ada with GitHub logins cleo-n, benb and ada-l.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { fakeApi } from './helpers.js';
import { testStore } from '../engine/helpers.js';
import { revertTarget, revertedSha, linkedIssues, isBot, GitHub } from '../../src/connectors/github/client.js';
import { createGitHubIntake, parseLogins, parseIntegrationPrs, groupDirectCommits, playerOfCommit } from '../../src/connectors/github/intake.js';
import { parseGitHubHook } from '../../src/connectors/github/webhook.js';
import { directNumber } from '../../src/engine/store.js';
import { judgePrs, applyReverts } from '../../src/engine/judge-work.js';
import { readPlayerWeek } from '../../src/engine/view.js';
import { createGitHubSources } from '../../src/connectors/github/index.js';

const syncPrs = ({ store, github, org, logins, now }) => createGitHubIntake({ store, github, org, logins, now: () => now }).reconcilePrs();
const syncDirect = ({ store, github, org, logins, now, repo = null, branch = null }) => createGitHubIntake({ store, github, org, logins, now: () => now }).reconcileDirect({ repo, branch });
const commit = (sha, at, extra = {}) => ({ repo: 'o/claw', sha, message: `feat: ${sha}`, at, author: 'cleo-n', email: '', bot: false, ...extra });
const LOGINS = parseLogins('cleo=cleo-n,ben=benb');

test('revert detection reads the PR GitHub generates', () => {
  assert.equal(revertTarget('Revert "Add thing"', 'Reverts northwind-labs/app#12', 'northwind-labs/app'), 'northwind-labs/app#12');
  assert.equal(revertTarget('Revert thing', 'reverts #9', 'northwind-labs/x'), 'northwind-labs/x#9');
  assert.equal(revertTarget('Add revert button', 'Reverts #9', 'northwind-labs/x'), null);
  assert.equal(revertTarget('Revert it', 'no reference', 'northwind-labs/x'), null);
});

test('linked issues come from closing keywords in the same repo', () => {
  assert.deepEqual(linkedIssues('Fixes #1, closes northwind-labs/a#2 and resolved other/b#3. See #4', 'northwind-labs/a'), [1, 2]);
  assert.deepEqual(linkedIssues(null, 'r'), []);
});

test('bots are spotted by type or name', () => {
  assert.equal(isBot({ type: 'Bot', login: 'x' }), true);
  assert.equal(isBot({ type: 'User', login: 'dependabot[bot]' }), true);
  assert.equal(isBot({ type: 'User', login: 'cleo-n' }), false);
});

test('github search maps results and drops bots later', async () => {
  const fetch = async (url) => { assert.match(url, /is%3Apr|is:pr/); return { ok: true, json: async () => ({ total_count: 1, incomplete_results: false, items: [{ number: 5, title: 'T', body: 'B', html_url: 'u', repository_url: 'https://api.github.com/repos/northwind-labs/app', user: { login: 'a', type: 'User' }, pull_request: { merged_at: '2026-11-01T00:00:00Z' } }] }) }; };
  const [pr] = await new GitHub({ token: 't', fetch }).mergedSince('northwind-labs', '2026-10-01', '2026-12-01');
  assert.equal(pr.repo, 'northwind-labs/app');
  assert.equal(pr.mergedAt, '2026-11-01T00:00:00Z');
});

test('logins map to players, case-insensitively', () => {
  const logins = parseLogins('cleo=Cleo-N, ben=benb ,bad');
  assert.equal(logins.get('cleo-n'), 'cleo');
  assert.equal(logins.get('benb'), 'ben');
  assert.equal(logins.size, 2);
});

test('sync keeps players only, skips bots, and records reverts by anyone', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  const pr = (number, author, extra = {}) => ({ repo: 'o/r', number, title: `T${number}`, body: '', url: 'u', mergedAt: '2026-11-17T12:00:00Z', author, bot: false, ...extra });
  const github = { verifiesRevert: async () => true, mergedSince: async () => [pr(1, 'cleo-n'), pr(2, 'someone-else'), pr(3, 'dependabot[bot]', { bot: true }), pr(4, 'benb', { title: 'Revert "T1"', body: 'Reverts o/r#1' })] };
  const result = await syncPrs({ store, github, org: 'o', logins: parseLogins('cleo=cleo-n,ben=benb'), now: '2026-11-18T12:00:00Z' });
  assert.equal(result.added, 2);
  assert.deepEqual(result.reverts.map((r) => r.target), ['o/r#1']);
  assert.equal((await store.getPr('o/r', 4)).is_revert, true);
  assert.equal((await store.unjudgedPrs(10)).length, 1);
  assert.equal(await store.getPr('o/r', 2), null);
  assert.equal(await store.getPr('o/r', 3), null);
});

test('only a merged same-repo revert with matching commit and inverse changes deducts credit', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  const merged = '2026-11-17T12:00:00Z', sha = 'a'.repeat(40);
  const pr = (number) => ({ number, user: { login: 'benb' }, title: 'Revert "Search"', body: 'Reverts #1',
    base: { ref: 'main' }, merged_at: merged, changed_files: 1, html_url: `https://github.com/o/r/pull/${number}` });
  const file = (patch) => [{ filename: 'search.js', status: 'modified', additions: 1, deletions: 1, patch }];
  const target = { ...pr(1), title: 'Search', body: '', user: { login: 'cleo-n' }, merge_commit_sha: sha };
  const candidate = pr(2);
  let message = 'Something else', diff = '@@ -1 +1 @@\n-other\n+change';
  const api = fakeApi({
    'GET /repos/o/r/pulls/1': () => target,
    'GET /repos/o/r/pulls/2': () => candidate,
    'GET /repos/o/r/pulls/2/commits': () => [{ commit: { message } }],
    'GET /repos/o/r/pulls/1/files': () => file('@@ -1 +1 @@\n-old\n+new'),
    'GET /repos/o/r/pulls/2/files': () => file(diff),
  });
  const intake = createGitHubIntake({ store, github: new GitHub({ fetch: api.fetch }), org: 'o', logins: LOGINS });
  const ingest = (number) => intake.ingestMergedPr({ repo: 'o/r', number });
  const score = async () => (await store.weeklyScores()).find((s) => s.player === 'cleo').score;
  await ingest(1);
  await store.applyRuling('o/r', 1, { size: 'M', summary: 's', reason: 'r', promptVersion: 'v', model: 'm' });
  const earned = await score();
  assert.ok(earned > 0);
  for (const body of ['Reverts elsewhere/repo#1', 'Reverts #99', 'Reverts #1']) {
    candidate.body = body;
    assert.equal((await ingest(2)).revert, null);
  }
  message = `Revert "Search"\n\nThis reverts commit ${sha}.`;
  assert.equal((await ingest(2)).revert, null); // commit metadata alone is still editable
  diff = '@@ -1 +1 @@\n-new\n+old';
  target.merged_at = null;
  assert.equal((await ingest(2)).revert, null);
  assert.equal((await store.getPr('o/r', 2)).is_revert, false);
  assert.equal(await score(), earned);
  target.merged_at = merged;
  const outcome = await ingest(2);
  assert.equal(outcome.revert.target, 'o/r#1');
  await applyReverts({ store, reverts: [outcome.revert] });
  assert.equal(await score(), 0);
});

test('direct commits group per push: per person, per repo, per day, scored at once', () => {
  const groups = groupDirectCommits([
    commit('a', '2026-11-03T18:00:00Z'), commit('b', '2026-11-03T20:00:00Z'),
    commit('c', '2026-11-03T20:00:00Z', { author: 'benb' }),
    commit('d', '2026-11-03T20:00:00Z', { repo: 'o/other' }),
    commit('e', '2026-11-04T20:00:00Z'),
  ], LOGINS, '2026-11-04T23:00:00Z');
  assert.equal(groups.length, 4, 'the running day is not held back');
  const cleo = groups.find((g) => g.player === 'cleo' && g.repo === 'o/claw' && g.day === '2026-11-03');
  assert.deepEqual(cleo.commits, ['a', 'b']);
  assert.equal(cleo.title, '2 direct commits to claw, 2026-11-03');
  assert.equal(cleo.mergedAt, '2026-11-03T20:00:00Z');
  assert.ok(cleo.number < 0);
  assert.equal(groups.find((g) => g.repo === 'o/other').title, 'feat: d');
});

test('a later push the same day is an item of its own, and a push read again keeps its number', () => {
  const first = groupDirectCommits([commit('a', '2026-11-04T18:00:00Z'), commit('b', '2026-11-04T18:05:00Z')], LOGINS, '2026-11-04T18:06:00Z');
  assert.equal(first.length, 1);
  // the next scan lists the earlier push again (overlap) and a new one: only the new commits make an item
  const second = groupDirectCommits([commit('a', '2026-11-04T18:00:00Z'), commit('b', '2026-11-04T18:05:00Z'), commit('c', '2026-11-04T20:00:00Z')],
    LOGINS, '2026-11-04T20:01:00Z', { seen: new Set(['a', 'b']) });
  assert.deepEqual(second.map((g) => g.commits), [['c']]);
  assert.notEqual(second[0].number, first[0].number);
  // the same push read again is the same row
  assert.equal(groupDirectCommits([commit('a', '2026-11-04T18:00:00Z'), commit('b', '2026-11-04T18:05:00Z')], LOGINS, '2026-11-05T09:00:00Z')[0].number, first[0].number);
  const lateNight = groupDirectCommits([commit('a', '2026-11-04T07:00:00Z'), commit('b', '2026-11-04T09:00:00Z')], LOGINS, '2026-11-06T09:00:00Z');
  assert.equal(lateNight.length, 2, 'Pacific time decides the day');
});

test('Friday splits at the close, and the part before it counts that week', () => {
  const before = commit('a', '2026-11-13T23:00:00Z'), after = commit('b', '2026-11-14T01:00:00Z');
  assert.equal(groupDirectCommits([before], LOGINS, '2026-11-14T00:30:00Z').length, 1);
  assert.equal(groupDirectCommits([after], LOGINS, '2026-11-14T02:00:00Z').length, 1);
  const groups = groupDirectCommits([before, after], LOGINS, '2026-11-15T12:00:00Z');
  assert.equal(groups.length, 2);
  assert.notEqual(groups[0].week, groups[1].week);
});

test('bots and other people are ignored', () => {
  assert.equal(groupDirectCommits([commit('a', '2026-11-03T18:00:00Z', { bot: true }), commit('b', '2026-11-03T18:00:00Z', { author: 'stranger' })], LOGINS, '2026-11-05T00:00:00Z').length, 0);
});

test('the walk follows the first-parent line, keeps direct commits, and stops at the date', async () => {
  const node = (oid, date, parent, extra = {}) => ({ oid, message: `m ${oid}`, committedDate: date, author: { name: 'Cleo', email: 'z@x', user: { login: 'cleo-n' } }, associatedPullRequests: { totalCount: 0 }, parents: { totalCount: parent ? 1 : 0, nodes: parent ? [parent] : [] }, ...extra });
  const old = node('old', '2026-10-01T00:00:00Z', null);
  const direct2 = node('d2', '2026-11-02T00:00:00Z', { oid: 'old' });
  const squash = node('sq', '2026-11-03T00:00:00Z', direct2, { associatedPullRequests: { totalCount: 1 } });
  const merge = { ...node('mg', '2026-11-04T00:00:00Z', squash), parents: { totalCount: 2, nodes: [squash] } };
  const bot = node('bt', '2026-11-05T00:00:00Z', merge, { author: { name: 'cursor[bot]', email: 'b@x', user: null } });
  const head = node('d1', '2026-11-06T00:00:00Z', bot);
  const bodies = [];
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body); bodies.push(body);
    if (body.variables.oid) { assert.equal(body.variables.oid, 'old'); return { ok: true, status: 200, json: async () => ({ data: { repository: { object: old } } }) }; }
    return { ok: true, status: 200, json: async () => ({ data: { repository: { defaultBranchRef: { target: head } } } }) };
  };
  const found = await new GitHub({ token: 't', fetch }).directCommits('o/r', '2026-10-15T00:00:00Z');
  assert.deepEqual(found.map((c) => [c.sha, c.bot]), [['d1', false], ['bt', true], ['d2', false]]);
  assert.equal(bodies.length, 2);
});

test('prDetails includes merge status and GitHub marks transient failures', async () => {
  const fetch = async (url) => {
    if (url.endsWith('/pulls/453')) return { ok: true, status: 200, json: async () => ({ number: 453, title: 'T', body: 'why this is a draft', user: { login: 'cleo-n' }, merged_at: '2026-11-14T11:29:00Z', base: { ref: 'main' }, changed_files: 1, additions: 1, deletions: 0 }) };
    return { ok: true, status: 200, json: async () => [] };
  };
  const details = await new GitHub({ token: 't', fetch }).prDetails('northwind-labs/app', 453);
  assert.equal(details.merged, true);
  assert.equal(details.mergedAt, '2026-11-14T11:29:00Z');
  assert.equal(details.base, 'main');
  await assert.rejects(new GitHub({ token: 't', fetch: async () => ({ ok: false, status: 502 }) }).request('/x'), (e) => e.transient === true && e.status === 502);
  await assert.rejects(new GitHub({ token: 't', fetch: async () => ({ ok: false, status: 429 }) }).request('/x'), (e) => e.transient === true && e.status === 429);
  await assert.rejects(new GitHub({ token: 't', fetch: async () => ({ ok: false, status: 404 }) }).request('/x'), (e) => e.transient === false && e.status === 404);
  await assert.rejects(new GitHub({ token: 't', fetch: async () => { throw new Error('network'); } }).request('/x'), (e) => e.transient === true);
});

test('a GitHub outage is retried, and an empty repo has no commits', async () => {
  let calls = 0;
  const fetch = async () => { calls += 1; return calls < 3 ? { ok: false, status: 502 } : { ok: true, status: 200, json: async () => ({ data: { repository: { defaultBranchRef: null } } }) }; };
  assert.deepEqual(await new GitHub({ token: 't', fetch }).directCommits('o/r', '2026-10-15T00:00:00Z'), []);
  assert.equal(calls, 3);
});

test('a commit whose email is not linked to an account still finds its player', () => {
  assert.equal(playerOfCommit(commit('a', 'x', { author: '', email: 'cleo@northwind.example' }), LOGINS), 'cleo');
  assert.equal(playerOfCommit(commit('a', 'x', { author: '', email: '123+benb@users.noreply.github.com' }), LOGINS), 'ben');
  assert.equal(playerOfCommit(commit('a', 'x', { author: '', email: 'someone@else.com' }), LOGINS), null);
});

test('the number for a group is stable and fits the column', () => {
  const n = directNumber('o/r', 'cleo', '2026-11-03', '2026-11-06');
  assert.equal(n, directNumber('o/r', 'cleo', '2026-11-03', '2026-11-06'));
  assert.notEqual(n, directNumber('o/r', 'ben', '2026-11-03', '2026-11-06'));
  assert.ok(n < 0 && n > -(2 ** 31));
});

test('git revert messages name the commit they undo', () => {
  assert.equal(revertedSha('Revert "x"\n\nThis reverts commit abc1234def.'), 'abc1234def');
  assert.equal(revertedSha('feat: this reverts commit abc1234'), null);
});

test('direct sync stores groups once, and judges them with the same flow', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  const github = {
    activeRepos: async () => [{ repo: 'o/claw', branch: 'main' }],
    directCommits: async () => [commit('a', '2026-11-16T18:00:00Z'), commit('b', '2026-11-16T19:00:00Z')],
    prOfCommit: async () => null,
    commitDetails: async (repo, shas, title) => ({ repo, number: 0, title, commits: shas, files: [], perCommit: shas.map((sha) => ({ sha, message: sha, files: [] })) }),
  };
  const now = '2026-11-18T12:00:00Z';
  assert.equal((await syncDirect({ store, github, org: 'o', logins: LOGINS, now })).groups, 1);
  await syncDirect({ store, github, org: 'o', logins: LOGINS, now });
  const queue = await store.unjudgedPrs(10);
  assert.equal(queue.length, 1);
  assert.deepEqual(queue[0].commits, ['a', 'b']);
  const feature = (title, size, commits) => ({ title, size, summary: 's', reason: 'r', commits });
  const judge = { splitDirect: async (d) => ({ features: [feature('Search', 'M', [d.perCommit[0].sha]), feature('Bump', 'none', [d.perCommit[1].sha])], promptVersion: 'v', model: 'm' }) };
  assert.equal((await judgePrs({ store, github, judge })).judged, 1);
  assert.equal((await store.weeklyScores()).find((s) => s.player === 'cleo').score, 3);
  assert.equal((await store.unjudgedPrs(10)).length, 0);
  const { items } = await readPlayerWeek(store, 'cleo', '2026-11-20');
  assert.deepEqual(items.map((i) => [i.title, i.type, i.points]), [['Search', 'M', 3], ['Bump', 'none', 0]]);
  assert.equal(items[0].url, 'https://github.com/o/claw/commit/a');
  await store.overridePr('o/claw', items[0].number, { size: 'L', reason: 'Bigger', by: 'ben@northwind.example' });
  assert.equal((await store.weeklyScores()).find((s) => s.player === 'cleo').score, 8);
  await syncDirect({ store, github, org: 'o', logins: LOGINS, now });
  assert.equal((await store.unjudgedPrs(10)).length, 0);
});

test('a direct commit that reverts a PR takes its points back', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  await store.upsertPr({ repo: 'o/claw', number: 7, player: 'cleo', author: 'z', title: 'T', url: 'u', mergedAt: '2026-11-16T12:00:00Z', isRevert: false, reverts: null });
  await store.applyRuling('o/claw', 7, { size: 'M', summary: 's', reason: 'r', promptVersion: 'v', model: 'm' });
  const github = {
    activeRepos: async () => [{ repo: 'o/claw', branch: 'main' }],
    directCommits: async () => [commit('r', '2026-11-17T18:00:00Z', { message: 'Revert "T"\n\nThis reverts commit abcdef12.' })],
    prOfCommit: async () => 'o/claw#7',
  };
  const result = await syncDirect({ store, github, org: 'o', logins: LOGINS, now: '2026-11-18T12:00:00Z' });
  assert.equal(result.groups, 0);
  await applyReverts({ store, reverts: result.reverts });
  assert.equal((await store.weeklyScores()).find((s) => s.player === 'cleo').score, 0);
});

test('PRs of any player score, by login: nothing restricts them to engineers', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  const pr = (number, author) => ({ repo: 'o/r', number, title: 'T' + number, body: '', url: 'u', mergedAt: '2026-11-17T12:00:00Z', author, bot: false });
  const github = { mergedSince: async () => [pr(1, 'cleo-n'), pr(2, 'ada-l'), pr(3, 'benb')] };
  const result = await syncPrs({ store, github, org: 'o', logins: parseLogins('cleo=cleo-n,ben=benb,ada=Ada-L'), now: '2026-11-18T12:00:00Z' });
  assert.equal(result.added, 3);
  assert.equal((await store.getPr('o/r', 2)).player, 'ada');
});

const IB_LOGINS = parseLogins('cleo=cleo-n,ben=benb');

test('parseIntegrationPrs parses valid owner/repo#number entries and deduplicates', () => {
  assert.deepEqual(
    parseIntegrationPrs('northwind-labs/app#306, invalid, northwind-labs/APP the integration PR, northwind-labs/site#42'),
    [{ repo: 'northwind-labs/app', number: 306 }, { repo: 'northwind-labs/site', number: 42 }],
  );
});

test('directNumber scopes non-default branches separately without changing default branch keys', () => {
  const mainKey = directNumber('northwind-labs/app', 'ben', '2026-11-11', '2026-11-13');
  assert.equal(mainKey, directNumber('northwind-labs/app', 'ben', '2026-11-11', '2026-11-13', null));
  const branchKey = directNumber('northwind-labs/app', 'ben', '2026-11-11', '2026-11-13', 'experiment/new-editor');
  assert.notEqual(mainKey, branchKey);
  assert.ok(branchKey < 0 && branchKey > -(2 ** 31));
});

test('GitHub.directCommits on an integration branch keeps fold-in merges, skips merged sub-PRs and main back-merges', async () => {
  const bNode = (oid, date, message, { parent2 = null, next = null } = {}) => ({
    oid,
    message,
    committedDate: date,
    author: { name: 'Ben', email: 'ben@northwind.example', user: { login: 'benb' } },
    parentOids: { nodes: parent2 ? [{ oid: next?.oid ?? 'prev' }, { oid: parent2 }] : next ? [{ oid: next.oid }] : [] },
    firstParent: { totalCount: parent2 ? 2 : next ? 1 : 0, nodes: next ? [next] : [] },
  });

  const mainCommit = 'main-sha-1';
  const old = bNode('old', '2026-11-01T00:00:00Z', 'old');
  const onMain = bNode(mainCommit, '2026-11-10T10:00:00Z', 'Already on main', { next: old });
  const backMerge = bNode('merge-main', '2026-11-12T12:00:00Z', "Merge branch 'main' into experiment/new-editor", { parent2: mainCommit, next: onMain });
  const subPrCommit = bNode('subpr-461', '2026-11-11T10:08:49Z', 'Round 4 candidate 3c', { next: backMerge });
  const foldIn = bNode('fold-1', '2026-11-16T17:13:47Z', 'Land frame-check-visibility-fix owner fold-in', {
    parent2: 'worker-tip-1',
    next: subPrCommit,
  });
  const directPush = bNode('direct-1', '2026-11-16T17:20:00Z', 'fix(native): keep editor active', {
    next: foldIn,
  });

  const gh = new GitHub({
    token: 't',
    fetch: async (_url, init) => {
      const body = JSON.parse(init.body);
      assert.equal(body.variables.ref, 'refs/heads/experiment/new-editor');
      return { ok: true, status: 200, json: async () => ({ data: { repository: { ref: { target: directPush } } } }) };
    },
  });

  const found = await gh.directCommits('northwind-labs/app', '2026-11-10T00:00:00Z', {
    branch: 'experiment/new-editor',
    baseBranch: 'main',
    defaultOids: new Set([mainCommit]),
    mergedMergeShas: new Set(['subpr-461']),
  });
  assert.deepEqual(found.map((c) => c.sha), ['direct-1', 'fold-1']);
});

test('GitHub.mergedBaseCommitShas collects both merge commits and branch commits for recent merged sub-PRs', async () => {
  const gh = new GitHub({
    token: 't',
    fetch: async (url) => {
      if (url.includes('/pulls?state=closed')) {
        return {
          ok: true, status: 200,
          json: async () => [
            { number: 408, merged_at: '2026-11-07T15:00:00Z', merge_commit_sha: 'm408' },
            { number: 461, merged_at: '2026-11-11T10:08:49Z', merge_commit_sha: 'm461' },
            { number: 499, merged_at: null, merge_commit_sha: null },
          ],
        };
      }
      if (url.includes('/pulls/461/commits')) {
        return { ok: true, status: 200, json: async () => [{ sha: 'c461a' }, { sha: 'c461b' }] };
      }
      return { ok: true, status: 200, json: async () => [] };
    },
  });
  const shas = await gh.mergedBaseCommitShas('northwind-labs/app', 'experiment/new-editor', '2026-11-10T00:00:00Z');
  assert.deepEqual([...shas].sort(), ['c461a', 'c461b', 'm408', 'm461']);
});

test('GitHub.commitDetails fetches commit diffs concurrently while keeping order and branch prompt', async () => {
  let inflight = 0, peak = 0;
  const gh = new GitHub({
    token: 't',
    fetch: async (url) => {
      inflight += 1;
      peak = Math.max(peak, inflight);
      await new Promise((r) => setTimeout(r, 10));
      inflight -= 1;
      const sha = url.split('/').pop();
      return { ok: true, status: 200, json: async () => ({ sha, commit: { message: `msg ${sha}` }, files: [{ filename: `${sha}.rs`, status: 'modified', additions: 1, deletions: 0, changes: 1, patch: '+x' }] }) };
    },
  });
  const shas = Array.from({ length: 12 }, (_, i) => `sha${i}`);
  const details = await gh.commitDetails('northwind-labs/app', shas, 'Commits', 'benb', { branch: 'experiment/new-editor', concurrency: 4 });
  assert.equal(peak, 4);
  assert.deepEqual(details.perCommit.map((c) => c.sha), shas);
  assert.match(details.body, /experiment\/new-editor/);
});

test('end-to-end: integration branch fold-ins score independently of main, skip sub-PRs, and suppress the integration PR on merge', async (t) => {
  const { store } = await testStore(t, '2026-11-17T12:00:00Z');
  // Seed main watermark far forward to verify integration branch uses its own independent watermark.
  await store.setState('commits_synced_at', '2026-11-16T20:00:00Z');

  let pr306Merged = false;
  const github = {
    activeRepos: async () => [{ repo: 'northwind-labs/app', branch: 'main' }],
    pullRequest: async (_repo, number) => ({
      repo: 'northwind-labs/app', number,
      state: pr306Merged ? 'closed' : 'open',
      merged: pr306Merged, mergedAt: pr306Merged ? '2026-11-17T10:00:00Z' : null,
      createdAt: '2026-10-31T03:45:09Z',
      base: 'main', head: 'experiment/new-editor',
      title: 'Native Rust frontend experiment', body: '', url: 'https://github.com/northwind-labs/app/pull/306',
      author: 'cleo-n', bot: false,
    }),
    mergedPr: async (repo, number) => (number === 306 && pr306Merged ? github.pullRequest(repo, number) : null),
    mergedSince: async () => [{
      repo: 'northwind-labs/app', number: 461, title: 'Round 4 candidate 3c', body: '', url: 'https://github.com/northwind-labs/app/pull/461',
      mergedAt: '2026-11-11T10:08:49Z', author: 'benb', bot: false, base: 'experiment/new-editor',
    }],
    mergedBaseCommitShas: async () => new Set(['sha-461']),
    defaultBranchOids: async () => new Set(['sha-main']),
    directCommits: async (repo, _since, opts = {}) => {
      if (!opts.branch) {
        return [{ repo, sha: 'sha-main-direct', message: 'Direct on main', at: '2026-11-16T18:00:00Z', author: 'benb', email: '', bot: false }];
      }
      return [
        { repo, branch: opts.branch, sha: 'fold-1', message: 'Land frame-check-visibility-fix owner fold-in', at: '2026-11-16T17:13:47Z', author: 'benb', email: '', bot: false },
        { repo, branch: opts.branch, sha: 'fold-2', message: 'Land editor-native-phase-import-fix owner fold-in', at: '2026-11-16T18:00:00Z', author: 'benb', email: '', bot: false },
      ];
    },
    prDetails: async (_repo, number) => ({ repo: 'northwind-labs/app', number, title: 'Round 4 candidate 3c', body: '', author: 'benb', commits: ['c1'], files: [] }),
    commitDetails: async (repo, shas, title, author, { branch } = {}) => ({
      repo, number: 0, title, author, branch,
      commits: shas, files: [],
      perCommit: shas.map((sha) => ({ sha, message: `msg ${sha}`, files: [] })),
    }),
  };

  const intake = createGitHubIntake({
    store, github, org: 'northwind-labs', logins: IB_LOGINS,
    integrationPrs: [{ repo: 'northwind-labs/app', number: 306 }],
    now: () => new Date('2026-11-17T12:00:00Z'),
  });
  await intake.primeBranches({ refresh: true });
  assert.equal(intake.isTrackedBranch('northwind-labs/app', 'experiment/new-editor'), true);
  assert.equal(intake.isTrackedBranch('northwind-labs/app', 'other'), false);

  const handlers = createGitHubSources({
    store, github, intake,
    judge: () => ({
      sizePr: async () => ({ size: 'L', summary: 'Sub-PR', reason: 'Big feature', promptVersion: 'v', model: 'm' }),
      splitDirect: async ({ perCommit }) => ({
        features: [{ title: `Landed ${perCommit.length} fold-ins`, size: 'M', summary: 'Fold-ins', reason: 'Real work', commits: perCommit.map((c) => c.sha) }],
        promptVersion: 'v', model: 'm',
      }),
    }),
    now: () => new Date('2026-11-17T12:00:00Z'),
  });

  await handlers.github({});
  await handlers.direct({});

  // Main direct commits (3 pts) and the integration branch fold-ins (3 pts) land in open week 2026-11-20 without key
  // collision or double-counting; sub-PR #461, merged the week before and first read now, counts in its own week.
  const scores = await store.weeklyScores();
  const ben20 = scores.find((s) => s.player === 'ben' && s.week === '2026-11-20');
  assert.equal(ben20.score, 6);
  assert.equal(scores.find((s) => s.player === 'ben' && s.week === '2026-11-13').score, 8);

  const { items } = await readPlayerWeek(store, 'ben', '2026-11-20');
  assert.equal(items.filter((i) => i.kind === 'pr').length, 2);

  // Now simulate the integration PR merging into main: webhook ingestion marks it as integration_pr (none, 0 pts), so cleo does not double-score.
  pr306Merged = true;
  await handlers.github({ repo: 'northwind-labs/app', number: 306 });
  const pr306Row = await store.getPr('northwind-labs/app', 306);
  assert.equal(pr306Row.size, 'none');
  assert.equal(pr306Row.work_kind, 'integration_pr');
  assert.equal((await store.weeklyScores()).some((s) => s.player === 'cleo' && s.score > 0), false);
});

const secret = 'test-secret';
const github = (body, event = 'push', signature) => {
  const raw = Buffer.from(JSON.stringify(body));
  return () => parseGitHubHook(raw, { 'x-github-event': event, 'x-hub-signature-256': signature ?? 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex') }, secret);
};

test('GitHub verifies raw bytes and filters events', () => {
  assert.equal(github({ ref: 'refs/heads/main', repository: { full_name: 'o/r', default_branch: 'main' } })()?.event, 'github:push');
  assert.equal(github({ ref: 'refs/heads/feature', repository: { full_name: 'o/r', default_branch: 'main' } })(), null);
  assert.equal(github({ action: 'closed', repository: { full_name: 'o/r' }, pull_request: { number: 12, merged: true } }, 'pull_request')?.()?.event, 'github:merged');
  assert.equal(github({ action: 'opened', pull_request: { merged: true } }, 'pull_request')(), null);
  assert.equal(github({ action: 'closed', pull_request: { merged: false } }, 'pull_request')(), null);
  assert.equal(github({}, 'ping')(), null);
  assert.throws(github({}, 'push', 'sha256=bad'), { status: 401 });
  assert.throws(() => parseGitHubHook(Buffer.from('{}'), {}, secret), { status: 401 });
  assert.throws(() => parseGitHubHook(Buffer.from('{}'), {}, ''), { status: 503 });
});

test('parseGitHubHook validates identity, matches tracked integration branches, and builds enqueue jobs', async (t) => {
  const sig = (raw) => 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
  const parse = (body, event = 'push', opts = {}) => {
    const raw = Buffer.from(JSON.stringify(body));
    return parseGitHubHook(raw, { 'x-github-event': event, 'x-hub-signature-256': sig(raw), 'x-github-delivery': 'd-1' }, secret, opts);
  };
  const tracked = (repo, branch) => repo === 'northwind-labs/app' && branch === 'experiment/new-editor';
  assert.deepEqual(
    parse({ ref: 'refs/heads/experiment/new-editor', repository: { full_name: 'northwind-labs/app', default_branch: 'main' } }, 'push', { isTrackedBranch: tracked }),
    {
      kind: 'branch_push', event: 'github:push',
      key: 'direct:northwind-labs/app:experiment/new-editor',
      repo: 'northwind-labs/app', branch: 'experiment/new-editor', isDefault: false,
      payload: { repo: 'northwind-labs/app', branch: 'experiment/new-editor' }, delivery: 'd-1',
    },
  );
  assert.equal(parse({ ref: 'refs/heads/other', repository: { full_name: 'northwind-labs/app', default_branch: 'main' } }, 'push', { isTrackedBranch: tracked }), null);
  assert.throws(() => parse({ action: 'closed', pull_request: { merged: true } }, 'pull_request'), { status: 400 });

});

const searchRow = (number, at, repo = 'demo/app') => ({
  number, title: `Change ${number}`, html_url: `https://example.test/${repo}/pull/${number}`,
  repository_url: `https://api.github.com/repos/${repo}`, user: { login: 'player' }, pull_request: { merged_at: at },
});

// Model GitHub's 1,000-hit cap independently of the total it reports.
function searchApi(rows, intercept = () => {}) {
  return fakeApi({ 'GET /search/issues': ({ url }) => {
    const { searchParams } = url;
    const range = searchParams.get('q').match(/merged:(\S+)\.\.(\S+)/);
    assert.ok(range, 'a bounded merged-time range is required');
    const page = Number(searchParams.get('page'));
    const hits = rows.filter(({ pull_request: { merged_at } }) =>
      Date.parse(range[1]) <= Date.parse(merged_at) && Date.parse(merged_at) <= Date.parse(range[2]));
    const result = { total_count: hits.length, incomplete_results: false,
      items: hits.slice(0, 1000).slice((page - 1) * 100, page * 100) };
    return intercept(result, page) ?? result;
  } });
}

test('PR catch-up covers capped search before checkpointing and can retry after a failed subwindow', async (t) => {
  const since = '2026-01-01T00:00:00.000Z', until = '2026-02-01T00:00:00.000Z';
  const rows = Array.from({ length: 1100 }, (_, i) => searchRow(i + 1,
    i < 550 ? '2026-01-02T00:00:00Z' : '2026-01-02T00:00:01Z'));
  rows.push(searchRow(1101, until), searchRow(1, until, 'demo/ignored'), searchRow(1102, '2026-02-01T00:00:01Z'));
  let failure;
  const api = searchApi(rows, (result, page) => {
    if (failure === 'missing window' && result.total_count === 550) return { ...result, total_count: 0, items: [] };
    if (result.total_count <= 1000 && page === 2) {
      if (failure === 'incomplete') return { ...result, incomplete_results: true };
      if (failure === 'http') return [503, {}];
      if (failure === 'overlap') result.items[0] = rows[0];
    }
  });
  const { store, db } = await testStore(t, until);
  const intake = createGitHubIntake({ store, github: new GitHub({ fetch: api.fetch }), org: 'demo',
    logins: parseLogins('cleo=player'), repos: ['demo/app'], now: () => until });
  await store.setState('prs_synced_at', since);
  for (failure of ['incomplete', 'http', 'overlap', 'missing window']) {
    await assert.rejects(intake.reconcilePrs(), failure === 'http' ? /503/ : /Incomplete GitHub PR search/);
    assert.equal(await store.getState('prs_synced_at'), since);
  }
  failure = null;
  assert.equal((await intake.reconcilePrs()).seen, 1101);
  assert.equal(await store.getState('prs_synced_at'), until);
  assert.equal((await intake.reconcilePrs()).seen, 1, 'overlap sees the boundary PR again');
  const imported = (await db.query('SELECT repo, number FROM prs ORDER BY number')).rows;
  assert.deepEqual(imported, rows.slice(0, 1101).map(({ number }) => ({ repo: 'demo/app', number })));
});

test('exactly 1,000 PRs in one second are pageable; more leave the checkpoint pending', async () => {
  const at = '2026-01-02T00:00:00Z';
  const rows = Array.from({ length: 1000 }, (_, i) => searchRow(i + 1, at));
  const api = searchApi(rows), github = new GitHub({ fetch: api.fetch });
  assert.equal((await github.mergedSince('demo', at, at)).length, 1000);
  assert.equal(api.calls.length, 10);
  rows.push(searchRow(1001, at));
  let checkpoint = at;
  const store = { getState: () => checkpoint, setState: (_, value) => { checkpoint = value; } };
  const intake = createGitHubIntake({ github, org: 'demo', store, now: () => '2026-01-03T00:00:00Z' });
  await assert.rejects(intake.reconcilePrs(), /exceeds 1,000 results in one second/);
  assert.equal(checkpoint, at);
});

test('direct commit reads use the deployment GraphQL endpoint while REST stays on its own base', async () => {
  for (const base of ['https://source.example/api/v3', 'https://source.example/api/v3/', 'https://api.github.com']) {
    const enterprise = base.includes('source.example');
    const graphql = enterprise ? 'https://source.example/api/graphql' : 'https://api.github.com/graphql';
    const rest = base.replace(/\/$/, '');
    const fetch = async (url, init) => {
      assert.equal(init.headers.Authorization, 'Bearer demo-token');
      if (!init.method) {
        assert.equal(url, `${rest}/orgs/demo/repos?type=all&per_page=100&page=1`);
        return Response.json([{ full_name: 'demo/app', default_branch: 'main' }]);
      }
      assert.equal(url, graphql);
      assert.equal(init.method, 'POST');
      const { variables } = JSON.parse(init.body);
      const branch = variables.ref === 'refs/heads/integration';
      const target = { oid: branch ? 'integration-sha' : 'main-sha', committedDate: '2026-01-02T00:00:00Z',
        parents: { totalCount: 0, nodes: [] }, associatedPullRequests: { totalCount: 0 } };
      return Response.json({ data: { repository: { [branch ? 'ref' : 'defaultBranchRef']: { target } } } });
    };
    const github = new GitHub({ token: 'demo-token', apiUrl: base, fetch });
    const [{ repo }] = await github.activeRepos('demo');
    assert.equal((await github.directCommits(repo, '2026-01-01'))[0].sha, 'main-sha');
    assert.equal((await github.directCommits(repo, '2026-01-01', { branch: 'integration' }))[0].sha, 'integration-sha');
  }
});
