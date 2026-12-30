// Admin API: who plays. A player is a row in the players table (engine/config.js reads it): a stable id used in the
// ledger and the game, a display name, an optional link to a member (so they can sign in and play), a lane (a label
// only; scoring ignores it), active dates and a display position. Per-source identities (GitHub login, X handle, ...)
// belong to the connectors; an admin can also set them here (setPlayerIdentity), for handles a member cannot prove
// by signing in (an X handle, or a GitHub login when GitHub sign-in is off).
import { HttpError } from '../http/util.js';
import { ValidationError } from '../core/settings.js';
import { audit } from '../core/audit.js';
import { loadConnectors } from '../connectors/registry.js';

const ID = /^[a-z][a-z0-9_-]{0,31}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const LANES = ['engineering', 'outreach', 'design', 'product', 'operations', 'marketing'];
const iso = (d) => (d == null ? null : d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const validDate = (v) => typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

// A player id from a display name: 'Ada Lovelace' -> 'ada-lovelace'.
export const slug = (name) => String(name ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+/, '').replace(/-+$/, '').slice(0, 32).replace(/-+$/, '');

const shape = (r) => ({
  id: r.id, name: r.name, lane: r.lane, active: r.active, activeFrom: iso(r.active_from), activeUntil: iso(r.active_until),
  position: r.position, identities: r.identities ?? {}, userId: r.user_id, email: r.email ?? null, userName: r.user_name ?? null,
  events: Number(r.events ?? 0),
});

// The handles players can have: every identity connector's field, and every connector's playerField (a handle only an
// admin sets, which links no account: a LinkedIn profile, so the messages connector knows teammates)
// ({ connector, field, label, placeholder, hint?, connection }). normalize turns what was typed into the stored handle.
export async function identityFields() {
  const connectors = await loadConnectors();
  const own = connectors.filter((c) => c.user?.kind === 'identity' && typeof c.user.field === 'string')
    .map((c) => ({ connector: c.id, field: c.user.field, label: c.user.label ?? c.user.field, placeholder: c.user.placeholder ?? '', validate: c.user.validate, connection: true }));
  const extra = connectors.filter((c) => typeof c.playerField?.field === 'string')
    .map((c) => ({ connector: c.id, field: c.playerField.field, label: c.playerField.label ?? c.playerField.field, placeholder: c.playerField.placeholder ?? '',
      hint: c.playerField.hint, validate: c.playerField.validate, normalize: c.playerField.normalize, connection: false }));
  return [...own, ...extra];
}
const publicFields = async () => (await identityFields()).map(({ validate, normalize, ...f }) => f);

export async function listPlayers(db) {
  const players = (await db.query(
    `SELECT p.id, p.user_id, p.name, p.lane, p.active, p.active_from::text AS active_from, p.active_until::text AS active_until, p.identities, p.position, u.email, u.name AS user_name, (SELECT count(*) FROM ledger l WHERE l.player = p.id) AS events
       FROM players p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.position, p.created_at, p.id`)).rows.map(shape);
  const linked = new Set(players.map((p) => p.userId).filter(Boolean));
  const members = (await db.query("SELECT id, email, name, status FROM users ORDER BY created_at")).rows
    .map((u) => ({ id: u.id, email: u.email, name: u.name, status: u.status, player: linked.has(u.id) ? players.find((p) => p.userId === u.id).id : null }));
  return { players, members, lanes: LANES, identityFields: await publicFields() };
}

// Checks the editable fields of a player. partial: only the fields given (PATCH).
function check(input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError({ player: 'must be an object' });
  const errors = {};
  const out = {};
  const has = (k) => input[k] !== undefined;
  if (!partial || has('name')) {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 60) errors.name = 'must be 1 to 60 characters';
    else out.name = name;
  }
  if (!partial || has('lane')) {
    const lane = input.lane === undefined ? 'engineering' : typeof input.lane === 'string' ? input.lane.trim().toLowerCase() : '';
    if (!lane || lane.length > 40) errors.lane = 'must be 1 to 40 characters';
    else out.lane = lane;
  }
  if (has('userId')) {
    if (input.userId !== null && !Number.isInteger(input.userId)) errors.userId = 'must be a member id or null';
    else out.user_id = input.userId;
  }
  if (has('active')) {
    if (typeof input.active !== 'boolean') errors.active = 'must be true or false';
    else out.active = input.active;
  }
  for (const [key, column] of [['activeFrom', 'active_from'], ['activeUntil', 'active_until']]) {
    if (!has(key)) continue;
    const v = input[key];
    if (v === null || v === '') out[column] = null;
    else if (!validDate(v)) errors[key] = 'must be a date (YYYY-MM-DD) or empty';
    else out[column] = v;
  }
  if (Object.keys(errors).length) throw new ValidationError(errors);
  return out;
}

async function checkUser(t, userId, playerId = null) {
  if (userId === null || userId === undefined) return;
  const user = (await t.query('SELECT id FROM users WHERE id = $1', [userId])).rows[0];
  if (!user) throw new ValidationError({ userId: 'is not a member' });
  const other = (await t.query('SELECT id FROM players WHERE user_id = $1 AND id <> $2', [userId, playerId ?? ''])).rows[0];
  if (other) throw new ValidationError({ userId: `already plays as ${other.id}` });
}
const checkDates = (row) => {
  const from = iso(row.active_from), until = iso(row.active_until);
  if (from && until && until < from) throw new ValidationError({ activeUntil: 'must not be before the start date' });
};

export async function addPlayer(db, input, actor) {
  const fields = check(input);
  return db.tx(async (t) => {
    let id = input.id === undefined || input.id === '' ? slug(fields.name) : input.id;
    if (typeof id !== 'string' || !ID.test(id)) throw new ValidationError({ id: 'must start with a letter and use a-z, 0-9, - and _ (at most 32)' });
    const taken = async (candidate) => (await t.query('SELECT 1 FROM players WHERE id = $1', [candidate])).rows.length > 0;
    if (await taken(id)) {
      if (input.id) throw new ValidationError({ id: 'is already a player' });
      let n = 2;
      while (await taken(`${id.slice(0, 29)}-${n}`)) n += 1;
      id = `${id.slice(0, 29)}-${n}`;
    }
    await checkUser(t, fields.user_id, id);
    checkDates(fields);
    const position = Number((await t.query('SELECT COALESCE(max(position) + 1, 0) AS next FROM players')).rows[0].next);
    await t.query(
      `INSERT INTO players (id, user_id, name, lane, active, active_from, active_until, position) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, fields.user_id ?? null, fields.name, fields.lane, fields.active ?? true, fields.active_from ?? null, fields.active_until ?? null, position]);
    await audit(t, actor, 'player.create', id, { name: fields.name, lane: fields.lane, userId: fields.user_id ?? null });
    return id;
  });
}

export async function updatePlayer(db, id, input, actor) {
  const fields = check(input, { partial: true });
  if (!Object.keys(fields).length) throw new ValidationError({ player: 'nothing to change' });
  return db.tx(async (t) => {
    const before = (await t.query('SELECT id, user_id, name, lane, active, active_from::text AS active_from, active_until::text AS active_until, identities, position, created_at FROM players WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!before) throw new HttpError(404, 'not_found', 'No such player');
    if ('user_id' in fields) await checkUser(t, fields.user_id, id);
    const next = { ...before, ...fields };
    checkDates(next);
    const norm = (v) => (v instanceof Date ? iso(v) : v ?? null);
    const changed = Object.keys(fields).filter((k) => norm(before[k]) !== norm(fields[k]));
    if (!changed.length) return false;
    await t.query(
      'UPDATE players SET name = $2, lane = $3, user_id = $4, active = $5, active_from = $6, active_until = $7, updated_at = now() WHERE id = $1',
      [id, next.name, next.lane, next.user_id ?? null, next.active, iso(next.active_from), iso(next.active_until)]);
    await audit(t, actor, 'player.update', id, Object.fromEntries(changed.map((k) => [k, { from: norm(before[k]), to: fields[k] }])));
    return true;
  });
}

// An admin sets (or clears, value null/'') one handle of a player. Checked like a member's own link: the connector's
// validator, and no other player or member may hold it. When the player is linked to a member, their connection is
// kept in step so their Connections page shows it.
export async function setPlayerIdentity(db, id, field, value, actor) {
  const def = (await identityFields()).find((f) => f.field === field);
  if (!def) throw new HttpError(404, 'not_found', 'No connector uses that handle');
  const typed = value == null ? '' : typeof value === 'string' ? value.trim().replace(/^@/, '') : null;
  if (typed === null || typed.length > 200) throw new ValidationError({ value: 'must be text' });
  const handle = typed && def.normalize ? def.normalize(typed) : typed;
  if (handle) { const problem = def.validate?.(handle); if (problem) throw new ValidationError({ value: problem }); }
  return db.tx(async (t) => {
    const player = (await t.query('SELECT id, user_id, identities FROM players WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!player) throw new HttpError(404, 'not_found', 'No such player');
    const before = player.identities?.[field] ?? null;
    if ((before ?? '') === handle) return false;
    if (handle) {
      const other = (await t.query('SELECT id FROM players WHERE id <> $1 AND lower(identities->>$2) = lower($3)', [id, field, handle])).rows[0];
      if (other) throw new HttpError(409, 'conflict', `That handle belongs to the player ${other.id}`);
      const taken = def.connection && (await t.query('SELECT user_id FROM connections WHERE connector = $1 AND lower(external_id) = lower($2) AND user_id IS DISTINCT FROM $3', [def.connector, handle, player.user_id])).rows[0];
      if (taken) throw new HttpError(409, 'conflict', 'Another member already linked that account');
      await t.query('UPDATE players SET identities = identities || jsonb_build_object($2::text, $3::text), updated_at = now() WHERE id = $1', [id, field, handle]);
      if (player.user_id && def.connection) {
        await t.query(`INSERT INTO connections (user_id, connector, external_id, label, status, updated_at) VALUES ($1, $2, $3, $3, 'connected', now())
          ON CONFLICT (user_id, connector) WHERE is_primary DO UPDATE SET external_id = EXCLUDED.external_id, label = EXCLUDED.label, tokens = NULL, status = 'connected', last_error = NULL, updated_at = now()`,
        [player.user_id, def.connector, handle]);
      }
    } else {
      await t.query('UPDATE players SET identities = identities - $2::text, updated_at = now() WHERE id = $1', [id, field]);
      if (player.user_id && def.connection) await t.query('DELETE FROM connections WHERE connector = $1 AND user_id = $2 AND lower(external_id) = lower($3)', [def.connector, player.user_id, before]);
    }
    await audit(t, actor, 'player.identity', id, { field, from: before, to: handle || null });
    return true;
  });
}

// Every row that names a player, besides the players row itself: what purgePlayer erases.
const PLAYER_ROWS = ['ledger', 'prs', 'signals', 'excused_weeks', 'event_overrides', 'disputes', 'pto_days',
  'game_grants', 'game_loadouts', 'game_seen', 'game_appearances', 'game_portraits', 'game_homes', 'game_locations'];
const GAME_EVENT_ROWS = ['game_grants', 'game_loadouts', 'game_seen', 'game_appearances', 'game_portraits', 'game_homes', 'game_locations', 'game_guestbook'];

// Deletes an inactive player and everything they left behind: scores, PRs, judged signals, overrides, disputes, days
// off, and their game data and event log (so the id can be used again from scratch). The member stays a member.
async function purgePlayer(t, before, actor) {
  const id = before.id;
  if (before.active) throw new HttpError(409, 'still_active', 'Make the player inactive before deleting them entirely');
  const counts = {};
  // The game's log and grants are append-only except for the player being purged, in this transaction only (migration 102).
  await t.query("SELECT set_config('ranked.purge_player', $1, true)", [id]);
  // The game's log rows go last: every game table row points at the event that made it.
  const versions = (await t.query('SELECT version FROM game_events WHERE player = $1 OR actor = $1', [id])).rows.map((r) => r.version);
  for (const table of GAME_EVENT_ROWS) await t.query(`DELETE FROM ${table} WHERE event_version = ANY($1::bigint[])`, [versions]);
  await t.query('DELETE FROM game_guestbook WHERE host = $1 OR author = $1', [id]);
  for (const table of PLAYER_ROWS) {
    const n = (await t.query(`DELETE FROM ${table} WHERE player = $1`, [id])).rowCount;
    if (n) counts[table] = n;
  }
  const events = (await t.query('DELETE FROM game_events WHERE version = ANY($1::bigint[])', [versions])).rowCount;
  if (events) counts.game_events = events;
  await t.query("SELECT set_config('ranked.purge_player', '', true)");
  await t.query('DELETE FROM players WHERE id = $1', [id]);
  await audit(t, actor, 'player.purge', id, { name: before.name, deleted: counts });
  return 'purged';
}

// Removing a player with no history deletes them; one with history is only made inactive, so past weeks and earned
// game items stay intact. { purge: true } deletes an inactive player and all their history (purgePlayer).
export async function removePlayer(db, id, actor, { purge = false } = {}) {
  return db.tx(async (t) => {
    const before = (await t.query('SELECT id, user_id, name, lane, active, active_from::text AS active_from, active_until::text AS active_until, identities, position, created_at FROM players WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!before) throw new HttpError(404, 'not_found', 'No such player');
    if (purge) return purgePlayer(t, before, actor);
    // History is scores and PRs, and also game data (earned items, appearance, home): an imported player can have
    // those before their first score, and deleting them would orphan it.
    const history = (await t.query(`SELECT (SELECT count(*) FROM ledger WHERE player = $1) + (SELECT count(*) FROM prs WHERE player = $1)
      + (SELECT count(*) FROM game_grants WHERE player = $1) + (SELECT count(*) FROM game_appearances WHERE player = $1)
      + (SELECT count(*) FROM game_homes WHERE player = $1) AS n`, [id])).rows[0];
    if (Number(history.n) > 0) {
      await t.query('UPDATE players SET active = false, updated_at = now() WHERE id = $1', [id]);
      await audit(t, actor, 'player.deactivate', id, { reason: 'has scored history' });
      return 'deactivated';
    }
    await t.query('DELETE FROM players WHERE id = $1', [id]);
    await audit(t, actor, 'player.delete', id, { name: before.name });
    return 'deleted';
  });
}

export async function reorderPlayers(db, ids, actor) {
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string') || new Set(ids).size !== ids.length) throw new ValidationError({ ids: 'must be a list of player ids' });
  await db.tx(async (t) => {
    const all = (await t.query('SELECT id FROM players')).rows.map((r) => r.id);
    if (ids.length !== all.length || !ids.every((x) => all.includes(x))) throw new ValidationError({ ids: 'must list every player once' });
    for (const [i, id] of ids.entries()) await t.query('UPDATE players SET position = $2 WHERE id = $1', [id, i]);
    await audit(t, actor, 'player.reorder', null, { ids });
  });
}

export const playerRoutes = [
  { method: 'GET', path: '/api/admin/players', auth: 'admin', handler: (ctx) => listPlayers(ctx.db) },
  {
    method: 'POST', path: '/api/admin/players', auth: 'admin',
    async handler(ctx) {
      const id = await addPlayer(ctx.db, await ctx.body(), ctx.user);
      return { id, ...(await listPlayers(ctx.db)) };
    },
  },
  {
    method: 'PUT', path: '/api/admin/players/order', auth: 'admin',
    async handler(ctx) {
      await reorderPlayers(ctx.db, (await ctx.body()).ids, ctx.user);
      return listPlayers(ctx.db);
    },
  },
  {
    method: 'PATCH', path: '/api/admin/players/:id', auth: 'admin',
    async handler(ctx) {
      await updatePlayer(ctx.db, ctx.params.id, await ctx.body(), ctx.user);
      return listPlayers(ctx.db);
    },
  },
  {
    method: 'PUT', path: '/api/admin/players/:id/identities/:field', auth: 'admin',
    async handler(ctx) {
      await setPlayerIdentity(ctx.db, ctx.params.id, ctx.params.field, (await ctx.body()).value, ctx.user);
      return listPlayers(ctx.db);
    },
  },
  {
    method: 'DELETE', path: '/api/admin/players/:id', auth: 'admin',
    async handler(ctx) {
      const result = await removePlayer(ctx.db, ctx.params.id, ctx.user, { purge: ctx.url.searchParams.get('purge') === '1' });
      return { result, ...(await listPlayers(ctx.db)) };
    },
  },
];
