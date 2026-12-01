// The game's tables (migrations/004_game.sql): grants, loadouts, seen, appearances, portraits, locations, homes, guestbook. Same interface as memory-store.js; the pipeline in
// actions.js is the only writer. tx(work) runs work(db) in one transaction (Store.tx).
const n = (v) => (v == null ? v : Number(v));

export class PgGameStore {
  constructor(store) { this.store = store; }
  q(sql, args) { return this.store.query(sql, args); }
  tx(work) { return this.store.tx((s) => work(new PgGameStore(s))); }

  async head() { return n((await this.q('SELECT version FROM game_head WHERE id = 1')).rows[0]?.version ?? 0); }
  async lockHead() {
    const { rows } = await this.q('SELECT version FROM game_head WHERE id = 1 FOR UPDATE');
    if (!rows.length) throw new Error('game_head is missing: run the migrations');
    return n(rows[0].version);
  }
  async setHead(version) { await this.q('UPDATE game_head SET version = $1, updated_at = now() WHERE id = 1', [version]); }

  async eventByKey(key) {
    const { rows } = await this.q(`SELECT ${EVENT} FROM game_events WHERE key = $1`, [key]);
    return rows[0] ? toEvent(rows[0]) : null;
  }
  async appendEvent(e) {
    await this.q(`INSERT INTO game_events (version, key, actor, player, type, type_version, week, payload, at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`, [e.version, e.key, e.actor, e.player, e.type, e.v, e.week, JSON.stringify(e.payload), e.at]);
  }
  async countEvents({ actor, type, week }) {
    return n((await this.q('SELECT count(*) AS c FROM game_events WHERE actor = $1 AND type = $2 AND week = $3', [actor, type, week])).rows[0].c);
  }
  async events({ since = 0, limit = 1000 } = {}) {
    const { rows } = await this.q(`SELECT ${EVENT} FROM game_events WHERE version > $1 ORDER BY version LIMIT $2`, [since, limit]);
    return rows.map(toEvent);
  }

  async hasGrants() { return (await this.q('SELECT 1 FROM game_grants LIMIT 1')).rows.length > 0; }
  async hasGrant(player, item) { return (await this.q('SELECT 1 FROM game_grants WHERE player = $1 AND item = $2', [player, item])).rows.length > 0; }
  async grants() {
    return (await this.q('SELECT player, item, week::text AS week, reason, event_version AS version FROM game_grants ORDER BY week, player, item')).rows.map((r) => ({ ...r, version: n(r.version) }));
  }
  async insertGrant({ player, item, week, reason, version, at }) {
    await this.q(`INSERT INTO game_grants (player, item, week, reason, event_version, granted_at) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (player, item) DO NOTHING`, [player, item, week, reason, version, at]);
  }

  async choices(player = null) {
    const { rows } = await this.q(`SELECT player, slot, item, event_version AS version FROM game_loadouts ${player ? 'WHERE player = $1' : ''} ORDER BY player, slot`, player ? [player] : []);
    return rows.map((r) => ({ ...r, version: n(r.version) }));
  }
  async loadoutVersion(player) { return n((await this.q('SELECT coalesce(max(event_version), 0) AS v FROM game_loadouts WHERE player = $1', [player])).rows[0].v); }
  async setChoice({ player, slot, item, version, at }) {
    await this.q(`INSERT INTO game_loadouts (player, slot, item, event_version, updated_at) VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (player, slot) DO UPDATE SET item = EXCLUDED.item, event_version = EXCLUDED.event_version, updated_at = EXCLUDED.updated_at`, [player, slot, item, version, at]);
  }

  async seen(player) { return (await this.q('SELECT item FROM game_seen WHERE player = $1 ORDER BY item', [player])).rows.map((r) => r.item); }
  async addSeen({ player, items, version, at }) {
    for (const item of items) {
      await this.q('INSERT INTO game_seen (player, item, event_version, seen_at) VALUES ($1, $2, $3, $4) ON CONFLICT (player, item) DO NOTHING', [player, item, version, at]);
    }
  }
  async appearances() {
    return (await this.q('SELECT player, appearance, event_version AS version FROM game_appearances ORDER BY player')).rows.map((r) => ({ player: r.player, appearance: json(r.appearance), version: n(r.version) }));
  }
  async appearance(player) { return (await this.appearances()).find((a) => a.player === player) ?? null; }
  async appearanceVersion(player) { return n((await this.q('SELECT coalesce(max(event_version), 0) AS v FROM game_appearances WHERE player = $1', [player])).rows[0].v); }
  async setAppearance({ player, appearance, version, at }) {
    await this.q(`INSERT INTO game_appearances (player, appearance, event_version, updated_at) VALUES ($1, $2::jsonb, $3, $4)
      ON CONFLICT (player) DO UPDATE SET appearance = EXCLUDED.appearance, event_version = EXCLUDED.event_version, updated_at = EXCLUDED.updated_at`, [player, JSON.stringify(appearance), version, at]);
  }

  // A portrait's picture is read on its own (portrait); the state only needs which look each one shows (portraits).
  async portraits() {
    return (await this.q('SELECT player, look, sha, event_version AS version FROM game_portraits ORDER BY player')).rows.map((r) => ({ ...r, version: n(r.version) }));
  }
  async portrait(player) {
    const r = (await this.q('SELECT player, look, sha, png, event_version AS version FROM game_portraits WHERE player = $1', [player])).rows[0];
    return r ? { player, look: r.look, sha: r.sha, png: Buffer.from(r.png), version: n(r.version) } : null;
  }
  async setPortrait({ player, look, png, sha, version, at }) {
    await this.q(`INSERT INTO game_portraits (player, look, sha, png, event_version, updated_at) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (player) DO UPDATE SET look = EXCLUDED.look, sha = EXCLUDED.sha, png = EXCLUDED.png, event_version = EXCLUDED.event_version, updated_at = EXCLUDED.updated_at`, [player, look, sha, png, version, at]);
  }

  async homes() {
    return (await this.q('SELECT player, home, placed, event_version AS version FROM game_homes')).rows
      .map((r) => ({ player: r.player, home: json(r.home), placed: json(r.placed), version: n(r.version) }));
  }
  async home(player) {
    const r = (await this.q('SELECT home, placed, event_version AS version FROM game_homes WHERE player = $1', [player])).rows[0];
    return r ? { player, home: json(r.home), placed: json(r.placed), version: n(r.version) } : null;
  }
  async homeVersion(player) { return n((await this.q('SELECT coalesce(max(event_version), 0) AS v FROM game_homes WHERE player = $1', [player])).rows[0].v); }
  async setHome({ player, home, placed, version, at }) {
    await this.q(`INSERT INTO game_homes (player, home, placed, event_version, updated_at) VALUES ($1, $2::jsonb, $3::jsonb, $4, $5)
      ON CONFLICT (player) DO UPDATE SET home = EXCLUDED.home, placed = EXCLUDED.placed, event_version = EXCLUDED.event_version, updated_at = EXCLUDED.updated_at`, [player, JSON.stringify(home), JSON.stringify(placed), version, at]);
  }

  async locations() {
    return (await this.q('SELECT player, lat, lon, source, event_version AS version FROM game_locations ORDER BY player')).rows.map((r) => ({ ...r, lat: n(r.lat), lon: n(r.lon), version: n(r.version) }));
  }
  async location(player) { return (await this.locations()).find((l) => l.player === player) ?? null; }
  async setLocation({ player, lat, lon, source, version, at }) {
    await this.q(`INSERT INTO game_locations (player, lat, lon, source, event_version, updated_at) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (player) DO UPDATE SET lat = EXCLUDED.lat, lon = EXCLUDED.lon, source = EXCLUDED.source, event_version = EXCLUDED.event_version, updated_at = EXCLUDED.updated_at`, [player, lat, lon, source, version, at]);
  }

  // Newest first. id = the version of the event that signed.
  async guestbook(host, { limit = 200 } = {}) {
    const { rows } = await this.q('SELECT event_version AS id, host, author, text, at FROM game_guestbook WHERE host = $1 ORDER BY event_version DESC LIMIT $2', [host, limit]);
    return rows.map(toEntry);
  }
  async guestbookEntry(id) {
    const { rows } = await this.q('SELECT event_version AS id, host, author, text, at FROM game_guestbook WHERE event_version = $1', [id]);
    return rows[0] ? toEntry(rows[0]) : null;
  }
  async addGuestbook({ host, by, text, version, at }) {
    await this.q('INSERT INTO game_guestbook (event_version, host, author, text, at) VALUES ($1, $2, $3, $4, $5)', [version, host, by, text, at]);
  }
  async removeGuestbook(id) { await this.q('DELETE FROM game_guestbook WHERE event_version = $1', [id]); }
  // Signs by actor in host's book since a time (from the log, so deleting entries does not reset the limit).
  async countSigns({ actor, host, since }) {
    return n((await this.q("SELECT count(*) AS c FROM game_events WHERE actor = $1 AND type = 'guestbook.sign' AND payload->>'host' = $2 AND at > $3", [actor, host, since])).rows[0].c);
  }
}

const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const toEntry = (r) => ({ id: n(r.id), host: r.host, by: r.author, text: r.text, at: new Date(r.at).toISOString() });

const EVENT = `version, key, actor, player, type, type_version, week::text AS week, payload, at`;
const toEvent = (r) => ({
  version: n(r.version), key: r.key, actor: r.actor, player: r.player, type: r.type, v: r.type_version, week: r.week,
  payload: typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload, at: new Date(r.at).toISOString(),
});
