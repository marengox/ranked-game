// Unlike the judge's priorConversations, this read must never follow a domain, a fuzzy name or another player's history.
import { readSettings, ValidationError } from '../core/settings.js';
import { normalizeEmail } from '../core/users.js';
import { FREE_MAIL } from '../engine/counterparty-intake.js';
import { loadConnectors } from '../connectors/registry.js';
import { delegatedMailbox } from '../connectors/google/index.js';
import { GMAIL_SCOPE } from '../connectors/google/client.js';
import { isAutomatedAddress } from '../connectors/google/gmail.js';
import { identityOf } from '../connectors/unipile/chats.js';

const address = (s) => typeof s === 'string' && /^[^\s@<>\p{C}]{1,64}@[^\s@<>\p{C}]{1,253}\.[^\s@<>\p{C}]{2,63}$/u.test(s.trim());
const instant = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/;
function question(body) {
  const { owner, guests, before } = body ?? {};
  if (!address(owner)) throw new ValidationError({ owner: 'Give the account email' });
  if (!Array.isArray(guests) || !guests.every((g) => address(g?.email) && (g.name == null || typeof g.name === 'string'))) {
    throw new ValidationError({ guests: 'Give a list of guests with an email and optional name' });
  }
  if (typeof before !== 'string' || !instant.test(before) || !Number.isFinite(Date.parse(before)) ||
      new Date(before.slice(0, 10)).toISOString().slice(0, 10) !== before.slice(0, 10)) {
    throw new ValidationError({ before: 'Give an ISO timestamp with a time zone' });
  }
  return { owner: normalizeEmail(owner), guests: guests.map((g) => ({ email: normalizeEmail(g.email), name: fullName(g.name) })), before: Date.parse(before) };
}

// Keep spelling, accents, word order and middle names. Only known trailing credentials can be dropped.
function fullName(value) {
  const words = (value ?? '').normalize().trim().split(/\s+/);
  // Case matters for credentials: Peng is also a surname.
  while (words.length > 2 && /^(?:PE|PEng|CEng|EIT|PMP|PhD|MBA|MSc|CPA|CFA)$/.test(words.at(-1).replace(/[.,]/g, ''))) words.pop();
  const name = words.join(' ').replace(/,$/, '').toLowerCase();
  return !name.includes('@') && name.split(' ').filter((w) => /\p{L}.*\p{L}/u.test(w)).length >= 2 ? name : null;
}

function unique(map, key, value) {
  if (key) map.set(key, map.has(key) && map.get(key) !== value ? null : value);
}

// Read the current account links and published evidence in one snapshot. Never open connector credentials.
async function lookup(db, { owner, guests, before }) {
  const settings = await readSettings(db);
  const delegated = settings['connectors.google.auth'] === 'serviceAccount';
  const { rows: team } = await db.query(`SELECT p.active, p.identities, u.email, u.status,
    ARRAY(SELECT i.email FROM identities i WHERE i.user_id = u.id AND i.provider IN ('google','github')) AS verified,
    g.email AS google, g.status = 'connected' AND g.external_id IS NOT NULL AS connected, g.scopes ? $1 AS gmail,
    l.profile->>'linkedinId' AS member, CASE WHEN l.status = 'connected' THEN l.external_id END AS account
    FROM users u FULL JOIN players p ON p.user_id = u.id
    LEFT JOIN connections g ON g.user_id = u.id AND g.connector = 'google'
    LEFT JOIN connections l ON l.user_id = u.id AND l.connector = 'unipile'`, [GMAIL_SCOPE]);
  const matches = team.filter((p) => p.email === owner || p.verified.includes(owner) || p.google === owner || (delegated && delegatedMailbox(p) === owner));
  const [me] = matches;
  if (matches.length !== 1 || !me.active || me.status !== 'active') return [];
  const google = settings['connectors.google.enabled'] && me.connected && me.google === owner;
  if (!(me.email === owner && me.verified.includes(owner)) && !google) return [];

  const domains = new Set([...settings['access.allowedDomains'], owner.split('@')[1]]);
  const internal = new Set();
  for (const p of team) {
    const domain = p.email?.split('@')[1];
    if (p.active && domain) domains.add(domain);
    internal.add(p.email).add(p.google).add(delegatedMailbox(p));
    for (const alias of p.verified) internal.add(alias);
  }
  // Sharing a public mail provider does not make an otherwise unknown guest a teammate.
  for (const domain of FREE_MAIL) domains.delete(domain);
  const external = new Set(guests.map((g) => g.email).filter((email) =>
    !internal.has(email) && !domains.has(email.split('@')[1]) && !isAutomatedAddress(email)));
  if (!external.size) return [];

  const messages = [];
  const mailbox = delegated ? delegatedMailbox(me) === owner : google && me.gmail;
  if (settings['connectors.google.enabled'] && settings['connectors.google.gmail'] && mailbox) {
    const { rows } = await db.query(`SELECT payload FROM gmail_evidence WHERE owner = $1 AND kind = 'conversations'
      AND jsonb_array_length(payload->'participants') = 2 AND (payload #>> '{participants,0,identity}' = ANY($2::text[])
        OR payload #>> '{participants,1,identity}' = ANY($2::text[]))`, [owner, [...external]]);
    for (const { payload } of rows) {
      if (payload.hasBcc) continue;
      if (/^(?:Appointment (?:booked|cancelled|canceled|updated)|(?:Updated )?Invitation|Accepted|Declined|Tentative|Cancelled event|Canceled event):/i.test(payload.title?.trim())) continue;
      collect(messages, payload, 'email', owner, before, (p) => external.has(p.identity) && p.identity);
    }
  }
  if (settings['connectors.unipile.enabled'] && me.account && me.member && guests.some((g) => g.name)) {
    await linkedIn(db, messages, { me, team, guests, external, before });
  }
  return messages;
}

async function linkedIn(db, messages, { me, team, guests, external, before }) {
  const key = `unipile_chats:${me.account}`;
  const handles = team.filter((p) => p.identities?.linkedin).map((p) => `unipile_member:${p.identities.linkedin}`);
  const { rows } = await db.query('SELECT key, value FROM sync_state WHERE key = ANY($1::text[])', [[key, 'unipile_team', ...handles]]);
  const state = new Map(rows.map((r) => [r.key, r.value]));
  let chats, known;
  try {
    chats = Object.values(JSON.parse(state.get(key) ?? '{}').conversations ?? {});
    known = Object.values(JSON.parse(state.get('unipile_team') ?? '{}'));
  } catch { return; } // Never log a JSON parse error containing private text.
  const teammates = new Set([...known, ...team.map((p) => p.member), ...handles.map((h) => state.get(h))].map(identityOf));
  const member = identityOf(me.member);
  const emails = new Map(), names = new Map(), profiles = new Map(), profileNames = new Map();
  for (const { email, name } of guests) {
    unique(emails, name, email);
    if (name) unique(names, email, name);
  }
  // Even a namesake in a group conversation makes the profile ambiguous.
  for (const chat of chats) for (const p of chat.participants ?? []) {
    const name = fullName(p.name);
    if (!name) continue;
    unique(profiles, name, p.identity);
    unique(profileNames, p.identity, name);
  }
  for (const chat of chats) {
    collect(messages, chat, 'linkedin', member, before, (p) => {
      const name = fullName(p.name), email = emails.get(name);
      if (teammates.has(p.identity) || profiles.get(name) !== p.identity || profileNames.get(p.identity) !== name) return null;
      return external.has(email) && names.get(email) === name ? email : null;
    });
  }
}

// Filter entire lines before clipping: a credential label may occur after its value.
const sensitive = /password|passcode|\bpin\b|secret|api[ _-]?key|token|bearer|meeting id|dial[ -]?in|join by phone|transcript:|\brk_[\w-]{43}/i;
function excerpt(text) {
  return (text ?? '').normalize('NFKC').replace(/\p{Cf}/gu, '').split(/[\r\n]+/)
    .filter((line) => !sensitive.test(line)).join('\n').trim().slice(0, 500).toWellFormed();
}

function collect(out, conversation, channel, owner, before, match) {
  const people = conversation.participants ?? [];
  if (conversation.channel !== channel || conversation.owner !== owner || people.length !== 2 ||
      !people.some((p) => p.identity === owner && p.role === 'player')) return;
  const party = people.find((p) => p.identity && p.identity !== owner && p.role === 'party' && !p.automated);
  const guest = party && match(party);
  if (!guest) return;
  for (const m of conversation.messages ?? []) {
    const at = Date.parse(m.at);
    if (m.automated || !(at < before) || (m.sender !== owner && m.sender !== party.identity)) continue;
    const mine = m.sender === owner;
    if (channel === 'email' && (m.to?.length !== 1 || m.to[0] !== (mine ? party.identity : owner))) continue;
    const text = excerpt(m.text);
    if (text) out.push({ channel, guest, at: new Date(at).toISOString(), from: mine ? 'owner' : 'guest', text });
  }
}

export async function meetingContext(db, body) {
  const query = question(body);
  if (!query.guests.length) return { messages: [] };
  await loadConnectors();
  const messages = await db.tx(async (t) => {
    await t.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    return lookup(t, query);
  });
  const byTime = (a, b) => a.at.localeCompare(b.at);
  messages.sort(byTime);
  // Keep the latest exchange and opener per guest and channel, then fill with the most recent details.
  const first = new Map(), last = new Map();
  for (const m of messages) {
    const key = `${m.channel}:${m.guest}`;
    if (!first.has(key)) first.set(key, m);
    last.set(key, m);
  }
  const keys = [...last.keys()].sort((a, b) => byTime(last.get(b), last.get(a)));
  const selected = new Set([...keys.map((k) => last.get(k)), ...keys.map((k) => first.get(k)), ...messages.reverse()]);
  return { messages: [...selected].slice(0, 12).sort(byTime) };
}
