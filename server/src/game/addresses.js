import { estateStage } from './shared/estate.js';

// Match the active game roster, not historical standings. Missing slots stay reserved.
const district = `
  SELECT seed::text, (
    SELECT COALESCE(json_agg(json_build_object('id', p.id, 'slot', a.slot) ORDER BY a.slot), '[]')
      FROM world_addresses a JOIN players p ON p.id = a.player
     WHERE p.active
  ) AS addresses
  FROM game_world WHERE id = 1`;

export async function readDistrict(db, { street = false } = {}) {
  if (!street) return (await db.query(district)).rows[0];
  // The survey is fixed by the same automatic frontier as the plot picker,
  // never the furthest occupied lot. Keep the structures inside the server.
  const { rows: [row] } = await db.query(`
    SELECT d.*, (SELECT last_value FROM world_addresses_slot_seq) + ${ahead + 1} AS size,
      (SELECT json_agg(json_build_object('id', h.player, 'spaces', h.home->'spaces'))
         FROM game_homes h JOIN players p ON p.id = h.player
        WHERE p.active AND jsonb_array_length(h.home->'spaces') > 1) AS built
    FROM (${district}) d`);
  const built = new Map((row.built ?? []).map(home => [home.id, estateStage(home)]));
  const addresses = row.addresses.map(a => ({ ...a, stage: built.get(a.id) ?? 0 }));
  return { seed: row.seed, surveySize: Number(row.size), addresses };
}

export async function readPlotRevision(db) {
  const { rows } = await db.query('SELECT plot_revision FROM game_world WHERE id = 1');
  return Number(rows[0].plot_revision);
}

// Slots are indices in planSettlements. Tie the survey to automatic reservations,
// not the most distant Home: moving repeatedly must not grow the survey.
const ahead = 64;
const owner = `
  SELECT p.id AS owner, a.slot, (SELECT last_value FROM world_addresses_slot_seq) + ${ahead} AS last
    FROM players p JOIN world_addresses a ON a.player = p.id
   WHERE p.user_id = $1 AND p.active`;

export async function readPlots(db, userId) {
  const { rows } = await db.query(`
    SELECT owner, slot, row_to_json(d) AS district, ARRAY(
      SELECT n FROM generate_series(0, last::int) n
       WHERE NOT EXISTS (SELECT 1 FROM world_addresses WHERE slot = n)
       ORDER BY n
    ) AS available
    FROM (${owner}) me CROSS JOIN (${district}) d`, [userId]);
  return rows[0];
}

export async function choosePlot(db, userId, choice) {
  return db.tx(async q => {
    // Hold the player's link and reservation until the new snapshot is read.
    const { rows: [me] } = await q.query(`${owner} FOR UPDATE OF p, a`, [userId]);
    if (!me) return;
    const { from, slot } = choice ?? {};
    if (![from, slot].every(n => Number.isInteger(n) && n >= 0 && n <= me.last) || from === slot) {
      return { error: 'invalid_plot' };
    }
    if (me.slot !== from) return { error: 'stale_plot' };

    // Don't wait on an occupied plot (e.g. two owners trying to swap). The
    // unique constraint still arbitrates simultaneous claims to an empty one.
    const { rows } = await q.query(`
      UPDATE world_addresses SET slot = $2
       WHERE player = $1 AND NOT EXISTS (SELECT 1 FROM world_addresses WHERE slot = $2)
       RETURNING slot`, [me.owner, slot]);
    if (!rows.length) return { error: 'stale_plot' };
    await q.query('UPDATE game_world SET plot_revision = plot_revision + 1 WHERE id = 1');
    return readPlots(q, userId);
  }).catch(error => {
    if (error.code === '23505' && error.constraint === 'world_addresses_slot_key') return { error: 'stale_plot' };
    throw error;
  });
}
