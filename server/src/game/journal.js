// The caller holds the active player's row for the duration of a write.
// Map changes touch only the affected strips. Records never enter game state.
const summary = ({ id, count, best_ms, best }) => [
  id, { count, ...(best_ms !== null && { bestMs: best_ms }), ...(best !== null && { best }) },
];

export async function readJournal(q, player, seed) {
  const scope = [player, seed];
  const { rows } = await q.query('SELECT band, tiles::text FROM world_journal_map WHERE player = $1 AND seed = $2', scope);
  const cells = [];
  for (const { band, tiles } of rows) {
    for (let i = tiles.indexOf('1'); i !== -1; i = tiles.indexOf('1', i + 1)) cells.push(`${i - 256},${band - 256}`);
  }
  const records = await q.query('SELECT id, count, best_ms, best FROM world_journal_records WHERE player = $1 AND seed = $2', scope);
  return { cells, records: Object.fromEntries(records.rows.map(summary)) };
}

const invalid = { error: 'invalid' };

async function reveal(q, player, seed, cells) {
  if (!Array.isArray(cells) || !cells.length || cells.length > 256) return invalid;
  const indices = [];
  for (const cell of cells) {
    if (typeof cell !== 'string' || !/^-?\d{1,3},-?\d{1,3}$/.test(cell)) return invalid;
    const [x, z] = cell.split(',').map(Number);
    if (cell !== `${x},${z}` || x < -256 || x >= 256 || z < -256 || z >= 256) return invalid;
    indices.push((z + 256) * 512 + x + 256);
  }
  await q.query(`
    INSERT INTO world_journal_map (player, seed, band, tiles)
      SELECT $1, $2, n / 512, bit_or(set_bit(B'0'::bit(512), n % 512, 1))
        FROM unnest($3::integer[]) AS n GROUP BY n / 512
    ON CONFLICT (player, seed, band) DO UPDATE SET tiles = world_journal_map.tiles | EXCLUDED.tiles
  `, [player, seed, indices]);
  return { cells: [...new Set(cells)], records: {} };
}

const object = value => value && typeof value === 'object' && !Array.isArray(value);
const integer = (n, min) => Number.isInteger(n) && n >= min && n <= 2_147_483_647;

export async function writeJournal(q, player, seed, body) {
  if (!object(body)) return invalid;
  if (Object.keys(body).length === 1 && 'cells' in body) return reveal(q, player, seed, body.cells);

  const { id, detail } = body;
  if (Object.keys(body).some(k => k !== 'id' && k !== 'detail') ||
      typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(id) || id === 'constructor') return invalid;
  const activity = detail !== undefined;
  if (activity && (!object(detail) || Object.keys(detail).some(k => !['eventId', 'ms', 'score'].includes(k)) ||
      typeof detail.eventId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(detail.eventId) ||
      ('ms' in detail && !integer(detail.ms, 1)) || ('score' in detail && !integer(detail.score, 0)))) return invalid;

  const key = [player, seed, id];
  const { rows: [prior] } = await q.query(`
    SELECT id, activity, count, best_ms, best FROM world_journal_records
     WHERE player = $1 AND seed = $2 AND id = $3`, key);
  const delta = row => ({ cells: [], records: Object.fromEntries([summary(row)]) });
  if (prior) {
    if (prior.activity !== activity) return invalid;
    if (!activity) return delta(prior);
    const receipt = await q.query(`
      SELECT 1 FROM world_journal_receipts WHERE player = $1 AND seed = $2 AND id = $3 AND event_id = $4`,
    [...key, detail.eventId]);
    if (receipt.rows.length) return delta(prior);
  }

  // Bound arbitrary names and idempotency storage, without evicting old
  // receipts (a delayed retry must never increment the count a second time).
  const { rows: [size] } = await q.query(`
    SELECT count(*) AS entries, sum(count) FILTER (WHERE activity) AS runs
      FROM world_journal_records WHERE player = $1 AND seed = $2`, [player, seed]);
  if ((!prior && size.entries >= 512) || (activity && size.runs >= 65536)) return { error: 'limit' };

  const { rows: [row] } = await q.query(`
    INSERT INTO world_journal_records AS r (player, seed, id, activity, count, best_ms, best)
    VALUES ($1, $2, $3, $4, 1, $5, $6)
    ON CONFLICT (player, seed, id) DO UPDATE
      SET count = r.count + 1, best_ms = least(r.best_ms, EXCLUDED.best_ms), best = greatest(r.best, EXCLUDED.best)
    RETURNING id, count, best_ms, best`, [...key, activity, detail?.ms ?? null, detail?.score ?? null]);
  if (activity) await q.query('INSERT INTO world_journal_receipts (player, seed, id, event_id) VALUES ($1, $2, $3, $4)', [...key, detail.eventId]);
  return delta(row);
}
