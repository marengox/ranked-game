// Single evidence-shaping & budget module for both single-stage judging and two-stage gate+scorer evaluation.
import { partiesOf } from './parties.js';
import { evidenceView } from './conversation.js';

const NOISE = [
  /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|go\.sum|composer\.lock|Gemfile\.lock)$/,
  /(^|\/)(node_modules|vendor|third_party|dist|build|out|target|\.next|__generated__|generated|gen)\//,
  /\.(min\.(js|css)|map|snap|lock|pb\.go|pb\.ts|g\.dart|ipynb)$/,
  /(_pb2\.py|_generated\.\w+|\.generated\.\w+)$/,
];
export const isNoise = (path) => NOISE.some((pattern) => pattern.test(path));

export const MAX_DIFF_CHARS = 400_000;
export const MAX_EVIDENCE_DIFF = MAX_DIFF_CHARS;
export const MAX_LIST_CHARS = 60_000;
export const MAX_TEXT_CHARS = 20_000;
export const MAX_INPUT_CHARS = 900_000;
export const GATE_MAX_CHARS = 120_000;

export const sealed = (text, tag) => String(text ?? '').replaceAll(`</${tag}>`, `<\\/${tag}>`);
export const clipped = (text, max = MAX_TEXT_CHARS) => {
  const s = String(text ?? '');
  return s.length <= max ? s : `${s.slice(0, max)}\n[${s.length - max} more characters not shown]`;
};

const fileLine = (f) => `${f.status} ${f.filename} (+${f.additions} -${f.deletions})`;

// Lists files biggest first until the budget runs out, then sums up the rest by top folder.
export function listFiles(files, max = MAX_LIST_CHARS) {
  const ordered = [...files].sort((a, b) => b.changes - a.changes);
  const lines = [];
  let used = 0, i = 0;
  for (; i < ordered.length; i++) {
    const line = fileLine(ordered[i]);
    if (used + line.length + 1 > max) break;
    lines.push(line); used += line.length + 1;
  }
  const rest = ordered.slice(i);
  if (rest.length) {
    const folders = new Map();
    for (const f of rest) { const top = f.filename.split('/').slice(0, 2).join('/'); folders.set(top, (folders.get(top) ?? 0) + 1); }
    const top = [...folders.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([name, n]) => `${name} (${n})`).join(', ');
    lines.push(`...and ${rest.length} more files (+${rest.reduce((s, f) => s + f.additions, 0)} -${rest.reduce((s, f) => s + f.deletions, 0)}), mostly in: ${top}`);
  }
  return lines.join('\n');
}

// PR data from GitHub → the text the judge reads. Past the budget, the largest files are named
// with their sizes rather than shown, and the judge is told so: nothing is cut silently.
export function buildPrInput({ repo, number, title, body, author, merged = null, mergedAt = null, base = null, commits = [], files = [], issues = [], totals = null }) {
  const noise = files.filter((f) => isNoise(f.filename));
  const real = files.filter((f) => !isNoise(f.filename));
  const shown = [], withheld = [];
  let used = 0;
  for (const file of [...real].sort((a, b) => a.changes - b.changes)) {
    const patch = file.patch ?? '';
    if (patch && used + patch.length <= MAX_DIFF_CHARS) { shown.push(file); used += patch.length; } else withheld.push(file);
  }
  const status = merged || mergedAt ? `merged${base ? ` into ${base}` : ''}${mergedAt ? ` at ${mergedAt}` : ''}` : null;
  const sections = [
    `Repository: ${repo}\nPR: #${number}\nAuthor: ${author}${status ? `\nStatus: ${status}` : ''}\nTitle: ${title}`,
    `Description:\n${clipped(body?.trim() || '(none)')}`,
    `Commit messages:\n${clipped(commits.map((c) => `- ${c.split('\n')[0]}`).join('\n') || '(none)')}`,
    ...issues.map((issue) => `Linked issue #${issue.number}: ${issue.title}\n${clipped(issue.body?.trim() || '(no text)')}`),
    `Files changed:\n${listFiles(real) || '(none)'}`,
  ];
  if (totals && totals.changedFiles > files.length) sections.push(`This PR changes ${totals.changedFiles} files in total, and only ${files.length} could be read. Judge the rest from the description and commits.`);
  if (noise.length) sections.push(`Generated or vendored files, not shown:\n${listFiles(noise)}`);
  if (withheld.length) sections.push(`Files with no diff available here (binary, or too large to include). Judge these from their names and sizes:\n${listFiles(withheld)}`);
  sections.push(`Diff:\n${shown.map((f) => `--- ${f.filename}\n${f.patch}`).join('\n\n') || '(no diff available)'}`);
  return `<pull_request>\n${sealed(clipped(sections.join('\n\n'), MAX_INPUT_CHARS), 'pull_request')}\n</pull_request>`;
}

// A day's direct commits → the text the judge reads: each commit numbered, so its answer can
// point back at them. The same budget and noise rules as a PR apply.
export function buildDirectInput({ repo, author, perCommit = [] }) {
  let used = 0;
  const entries = perCommit.map((commit, i) => {
    const real = commit.files.filter((f) => !isNoise(f.filename));
    const noise = commit.files.filter((f) => isNoise(f.filename));
    const shown = [], withheld = [];
    for (const file of [...real].sort((a, b) => a.changes - b.changes)) {
      const patch = file.patch ?? '';
      if (patch && used + patch.length <= MAX_DIFF_CHARS) { shown.push(file); used += patch.length; } else withheld.push(file);
    }
    return [
      `Commit ${i + 1}: ${clipped(commit.message.trim())}`,
      `Files:\n${listFiles(real, 10_000) || '(none)'}`,
      ...(noise.length ? [`Generated or vendored files, not shown:\n${listFiles(noise, 5_000)}`] : []),
      ...(withheld.length ? [`No diff available here (binary, or too large to include). Judge these from their names and sizes:\n${listFiles(withheld, 5_000)}`] : []),
      `Diff:\n${shown.map((f) => `--- ${f.filename}\n${f.patch}`).join('\n\n') || '(no diff available)'}`,
    ].join('\n');
  });
  return `<direct_commits>\n${sealed(clipped(`Repository: ${repo}\nAuthor: ${author}\n\n${entries.join('\n\n=====\n\n')}`, MAX_INPUT_CHARS), 'direct_commits')}\n</direct_commits>`;
}

function boundFiles(files, budget) {
  let used = 0;
  return (files ?? []).map((f) => {
    const patch = f.patch ?? null;
    if (patch && used + patch.length <= budget.left) { used += patch.length; budget.left -= patch.length; return f; }
    return patch ? { ...f, patch: null } : f;
  });
}

export function boundedEvent(event) {
  if (event?.kind === 'pr') return { ...event, files: boundFiles(event.files, { left: MAX_DIFF_CHARS }) };
  if (event?.kind === 'direct') {
    const budget = { left: MAX_DIFF_CHARS };
    return { ...event, perCommit: (event.perCommit ?? []).map((c) => ({ ...c, files: boundFiles(c.files, budget) })) };
  }
  return event;
}

const noDiffs = (files, max) => listFiles((files ?? []).map((f) => ({
  status: f.status ?? 'modified',
  filename: f.filename,
  additions: f.additions ?? 0,
  deletions: f.deletions ?? 0,
  changes: f.changes ?? (f.additions ?? 0) + (f.deletions ?? 0),
})), max);

export function gateInput(event) {
  let summary = event;
  if (event?.kind === 'pr') {
    summary = {
      ...(event.companyContext ? { companyContext: event.companyContext } : {}),
      kind: 'pr', ref: event.ref, repo: event.repo, number: event.number, title: event.title, author: event.author,
      ...(event.mergedAt ? { mergedAt: event.mergedAt } : {}), ...(event.base ? { base: event.base } : {}),
      body: clipped(event.body, 12_000), totals: event.totals ?? null,
      commits: (event.commits ?? []).slice(0, 100).map((c) => clipped(String(c).split('\n')[0], 300)),
      issues: (event.issues ?? []).slice(0, 5).map((i) => ({ number: i.number, title: i.title, body: clipped(i.body, 3_000) })),
      files: noDiffs(event.files, 40_000),
    };
  } else if (event?.kind === 'direct') {
    summary = {
      ...(event.companyContext ? { companyContext: event.companyContext } : {}),
      kind: 'direct', ref: event.ref, repo: event.repo, title: event.title, summary: event.summary,
      commits: (event.perCommit ?? []).slice(0, 100).map((c) => ({ message: clipped(c.message, 1_000), files: noDiffs(c.files, 4_000) })),
    };
  } else if (event?.kind === 'outreach') {
    const { parties, counterpartyProfile, companyContext, ...rest } = evidenceView(event);
    summary = { ...(parties ? { parties } : {}), ...(counterpartyProfile ? { counterpartyProfile } : {}), ...(companyContext ? { companyContext } : {}), ...rest };
  }
  return clipped(JSON.stringify(summary), GATE_MAX_CHARS);
}

export function scoreEvidence(event) {
  if (event?.kind === 'pr') return buildPrInput(event);
  if (event?.kind === 'direct') {
    const perCommit = (event.perCommit ?? []).map((c) => ({ ...c, message: c.message ?? '', files: c.files ?? [] }));
    return `Feature: ${event.title ?? ''}\n${event.summary ?? ''}\n\n${buildDirectInput({ repo: event.repo, author: event.author, perCommit })}`;
  }
  return clipped(JSON.stringify(event?.kind === 'outreach' ? evidenceView(event) : event), MAX_INPUT_CHARS);
}

export { partiesOf };
