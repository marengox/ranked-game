// Deal and outreach candidate pipeline: resolves counterparty identity, deduplicates deals within
// RULES.dealCooldownDays, and attributes every deal across all players whose mailbox saw the counterparty.
// Signals come from signed-document notices in connected mailboxes and from the company's customers folder in Drive.
import { RULES, outreachOwner } from '../../engine/rules.js';
import { asJudge } from '../../engine/judge.js';
import { eventVerdict, modelCall, parallel, withClaim } from '../../engine/judge-work.js';
import {
  resolveCounterparty,
  findMatchingEmailPlayers,
} from '../../engine/counterparty-intake.js';
import { PLAYERS } from '../../engine/rules.js';

const FOLDER = 'application/vnd.google-apps.folder';
// Names skipped in the customers folder by default: anything starting with '_', templates and demos.
export const DEFAULT_IGNORE = ['_*', 'Template*', 'Demos'];
const glob = (pattern) => new RegExp('^' + String(pattern).trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i');
export const ignoredName = (name, ignore = DEFAULT_IGNORE) => ignore.some((p) => p && glob(p).test(String(name ?? '').trim()));

// A new customer is a new item in the customers folder, on the day it was created:
// - layout 'folders' (the default): one subfolder per customer; a folder created since a date is a deal.
// - layout 'files': every new file (a signed order form, a contract) is a deal, named after the file.
export async function customerFolders(drive, since, { folderId, layout = 'folders', ignore = DEFAULT_IGNORE } = {}) {
  if (!folderId) return [];
  const quoted = String(folderId).replaceAll('\\', '\\\\').replaceAll("'", "\\'");
  const kind = layout === 'files' ? `mimeType!='${FOLDER}'` : `mimeType='${FOLDER}'`;
  const items = [], tokens = new Set();
  let pageToken;
  do {
    const params = new URLSearchParams({
      q: `'${quoted}' in parents and trashed=false and ${kind} and createdTime > '${new Date(since).toISOString()}'`,
      supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', fields: 'nextPageToken,files(id,name,createdTime)', pageSize: '200',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await drive.get(`https://www.googleapis.com/drive/v3/files?${params}`);
    items.push(...(data.files ?? []));
    pageToken = data.nextPageToken;
    if (pageToken && tokens.has(pageToken)) throw new Error('Google Drive repeated a page token');
    if (pageToken) tokens.add(pageToken);
  } while (pageToken);
  const strip = (name) => layout === 'files' ? String(name).replace(/\.[a-z0-9]{2,5}$/i, '') : String(name);
  return items.filter((f) => !ignoredName(f.name, ignore))
    .map((f) => ({ ref: `drive:${f.id}`, source: 'drive', at: f.createdTime, name: strip(f.name) }));
}

const playerName = (id) => PLAYERS.find((p) => p.id === id)?.name ?? (id ? id.charAt(0).toUpperCase() + id.slice(1) : null);

export async function evaluateCandidate(store, judge, event) {
  if (!asJudge(judge)?.evaluateEvent) return event;
  const verdict = await eventVerdict(store, judge, { ...event, kind: 'outreach', ref: `${event.source}:${event.ref}` });
  const cap = RULES.outreach[event.stage];
  const points = Number.isFinite(cap) ? Math.min(verdict.points, cap) : verdict.points;
  return verdict.relevant && points > 0 ? { ...event, points } : null;
}

// Verdicts may finish in any order; ledger writes must not. Earliest prospect sighting wins.
export async function recordCandidates(store, judge, events, log, pending = []) {
  await store.addCandidates([...events, ...pending]);
  let waitingCount = 0, failed = 0, waiting, counted = 0;
  const byStage = {};
  const keyOf = event => JSON.stringify([event.prospect, event.stage]);
  const groups = new Map(events.map(event => [keyOf(event), event]));
  const work = (await store.pendingCandidates()).filter(event => !event.pending);
  const remaining = new Map();
  for (const event of work) {
    const key = keyOf(event);
    groups.delete(key);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  const flush = async (event) => {
    const n = await store.finalizeCandidates(event.prospect, event.stage);
    counted += n; byStage[event.stage] = (byStage[event.stage] ?? 0) + n;
  };
  await parallel(work, async (event) => {
    try {
      const evaluated = await evaluateCandidate(store, judge, event);
      await store.readyCandidate(event, evaluated);
    } catch (error) {
      await store.delayCandidate(event);
      if (error.transient) { waitingCount++; waiting = error.message; }
      else { failed++; log('ranked_event_failed', { ref: event.ref, error: error.message }); }
    }
    const key = keyOf(event);
    remaining.set(key, remaining.get(key) - 1);
    if (!remaining.get(key)) await flush(event);
  });
  // Already-evaluated input (including retries after a crash) still needs settlement.
  for (const event of groups.values()) await flush(event);
  return { counted, byStage, ...(waitingCount ? { waiting, waitingCount } : {}), ...(failed ? { failed } : {}) };
}

// Attribute every deal candidate across all teammates who received email involving that counterparty.
export async function attributeDealCandidates(store, candidates, { configuredMailboxes, extraMailboxes = [], dealOwner = null } = {}) {
  const deals = candidates.filter((c) => c.stage === 'deal');
  if (!deals.length) return candidates;
  const evidence = store.gmailAttributionEvidence ? await store.gmailAttributionEvidence(configuredMailboxes) : { signals: [], outreachRows: [], mailboxes: [] };
  const mailboxes = [...(evidence.mailboxes ?? []), ...extraMailboxes];
  return candidates.map((c) => {
    if (c.stage !== 'deal') return c;
    const matched = findMatchingEmailPlayers({
      prospect: c.prospect,
      counterparty: c.counterparty ?? c.prospect,
      mailboxes,
      signals: evidence.signals ?? [],
      outreachRows: evidence.outreachRows ?? [],
    });
    const base = new Set(matched);
    if (c.source === 'signed' && c.player) base.add(c.player);
    const players = base.size ? [...base] : [dealOwner ?? outreachOwner()].filter(Boolean);
    return { ...c, players, player: players[0] };
  });
}

const everyMailboxFailed = (unread) => (unread.length === 1 && !unread[0].player ? unread[0].error : unread.map((u) => `${u.player}: ${u.error}`).join('; '));

export async function collectSignalSources({
  store,
  source = null,
  drive = null,
  customers = null,
  since,
  now,
  log = () => {},
  mailboxes = null,
  preloadedSigned = null,
  preloadedStatus = null,
}) {
  const found = [];
  const unread = [];
  let ingestion = preloadedStatus;

  if (Array.isArray(preloadedSigned)) {
    found.push(...preloadedSigned);
  } else if (source?.ingestPass) {
    const pass = source.ingestPass({ store, since, now, log, mailboxes });
    const boxes = await parallel(pass.passes, async ({ player, pass: box }) => ({
      player, res: await box.refreshAll({ signed: since }),
    }), 3);
    for (const {player, res} of boxes) {
      found.push(...pass.tag(player, res.signed));
      if (res.error) {
        unread.push({ player, error: res.error.message });
        log('ranked_signals_mailbox_failed', { player, error: res.error.message });
      }
    }
    if (pass.passes.length && unread.length === pass.passes.length && !found.length) {
      throw new Error(everyMailboxFailed(unread));
    }
    ingestion = await pass.status();
  } else if (source?.mailboxes) {
    const boxes = source.mailboxes();
    for (const box of boxes) {
      try { found.push(...await box.signedDocs(since)); }
      catch (error) {
        unread.push({ player: box.player, error: error.message });
        found.push(...(error.rows ?? []).map((row) => ({ ...row, player: box.player })));
        log('ranked_signals_mailbox_failed', { player: box.player, error: error.message });
      }
    }
    if (boxes.length && unread.length === boxes.length && !source.prepare) throw new Error(everyMailboxFailed(unread));
    ingestion ??= source.status ? await source.status() : null;
  } else if (source?.signedDocs) {
    found.push(...await source.signedDocs(since));
  }

  const folders = drive && customers?.folderId
    ? (await customerFolders(drive, since, customers)).map((f) => ({
        ...f,
        subject: customers.layout === 'files' ? `New file in the customers folder: ${f.name}` : `New customer folder: ${f.name}`,
        player: customers.dealOwner ?? outreachOwner(),
        stage: 'deal',
        counterparty: f.name,
        reason: customers.layout === 'files' ? 'A new file in the customers folder.' : 'A new folder in the customers folder.',
      }))
    : [];
  return { found, folders, unread, ingestion };
}

export async function runSignalPipeline({
  store,
  source = null,
  judge = null,
  drive = null,
  customers = null,
  since,
  now = new Date().toISOString(),
  batch = null,
  log = () => {},
  mailboxes,
  aliases = '',
  preloadedSigned = null,
  preloadedStatus = null,
  configuredMailboxes,
  extraMailboxes = [],
}) {
  const { found, folders, unread, ingestion } = await collectSignalSources({
    store, source, drive, customers, since, now, log, mailboxes, preloadedSigned, preloadedStatus,
  });

  await store.addSignals([...found, ...folders]);
  let judged = 0, failed = 0, counted = 0, waiting, waitingCount = 0;
  const pending = [];
  const knownProspects = store.knownProspects ? await store.knownProspects() : [];

  if (judge) {
    await parallel(await store.unjudgedSignals(batch), async (signal) => {
      const evidence = { ...signal.evidence, ...signal, at: signal.occurred_at, player: playerName(signal.player) };
      let classified;
      try {
        const ref = `${signal.source}:${signal.ref}`;
        const ruling = await modelCall(() => withClaim(store, 'outreach', ref, async () => {
          const key = `signal_classification:${ref}`;
          const cached = await store.getState(key);
          const result = cached ? JSON.parse(cached) : await judge.classifySignal(evidence);
          if (!cached) await store.setState(key, JSON.stringify(result));
          return result;
        }));
        classified = ruling;
        const resolvedProspect = ruling.counterparty
          ? resolveCounterparty(ruling.counterparty, { knownProspects, aliases })
          : '';
        await store.tx(async (db) => {
          await db.ruleSignal(signal.ref, ruling);
          if (['deal', 'qualified'].includes(ruling.stage) && resolvedProspect) {
            await db.addCandidates([{
              ...signal.evidence,
              source: signal.source,
              ref: signal.ref,
              player: signal.player,
              title: signal.subject,
              at: signal.occurred_at,
              stage: ruling.stage,
              prospect: resolvedProspect,
              counterparty: ruling.counterparty,
              classifierReason: ruling.reason,
            }]);
          }
        });
        judged += 1;
      } catch (error) {
        if (!classified) {
          const cached = await store.getState(`signal_classification:${signal.source}:${signal.ref}`);
          if (cached) classified = JSON.parse(cached);
        }
        if (classified?.counterparty) {
          pending.push({
            ...signal.evidence,
            source: signal.source,
            ref: signal.ref,
            player: signal.player,
            title: signal.subject,
            prospect: resolveCounterparty(classified.counterparty, { knownProspects, aliases }),
            stage: classified.stage,
            at: signal.occurred_at,
            pending: true,
          });
        }
        if (error.transient) { waiting = error.message; waitingCount += 1; return; }
        failed += 1;
        await store.recordSignalFailure(signal.ref, error.message.slice(0, 500));
        log('ranked_signal_failed', { ref: signal.ref, error: error.message });
      }
    });
  }

  const excluded = await store.excludedProspects();
  const refreshedKnown = store.knownProspects ? await store.knownProspects() : knownProspects;
  const rawCandidates = (await store.winningSignals()).map((s) => ({
    ...s.evidence,
    prospect: resolveCounterparty(s.counterparty, { knownProspects: refreshedKnown, aliases }),
    counterparty: s.counterparty,
    stage: s.stage,
    at: s.occurred_at,
    source: s.source,
    ref: s.ref,
    title: s.subject,
    player: s.player,
  })).filter((s) => s.prospect && !excluded.has(s.prospect)).sort((a, b) => new Date(a.at) - new Date(b.at));

  const candidates = await attributeDealCandidates(store, rawCandidates, { configuredMailboxes, extraMailboxes, dealOwner: customers?.dealOwner ?? null });
  const result = await recordCandidates(store, judge, candidates, log, pending);
  counted += result.counted;
  failed += result.failed ?? 0;
  waitingCount += result.waitingCount ?? 0;
  waiting ??= result.waiting;
  return {
    found: found.length,
    folders: folders.length,
    judged,
    failed,
    counted,
    ...(ingestion ? { ingestion } : {}),
    ...(waitingCount ? { waiting, waitingCount } : {}),
    ...(unread.length ? { unread: unread.map((u) => u.player) } : {}),
  };
}
