// Shared by the Gmail and Unipile ingestion adapters. Only the sender uses HTTP.
const accounts = (ctx, provider) => (ctx?.settings?.customerFeedAccounts ?? [])
  .map((id) => id.trim()).filter((id) => /^[^\s\0]+$/.test(id))
  .map((id) => `${provider}:${provider === 'gmail' ? id.toLowerCase() : id}`);

// Normalize before enqueueing: one invalid message rejects the entire intake batch.
// PostgreSQL jsonb also cannot represent NULs in provider text.
export const feedString = (value) => String(value ?? '').replaceAll('\0', '').trim().toWellFormed();
export function messageObservation(message) {
  const { content } = message;
  const id = feedString(message.provider_message_id);
  const thread = feedString(message.thread_id);
  if (!id || !thread || !message.source_time) throw new Error('Missing customer feed message identity or time');
  return {
    ...message, provider_message_id: id, thread_id: thread,
    internet_message_id: feedString(message.internet_message_id) || null,
    content: {
      from: feedString(content.from), to: content.to.map(feedString).filter(Boolean),
      subject: feedString(content.subject), text: feedString(content.text),
    },
  };
}

export function customerFeed(ctx, provider, account, store, storageFor) {
  const key = `${provider}:${account}`;
  const storage = storageFor(store);
  if (!process.env.CUSTOMER_FEED_URL || !accounts(ctx, provider).includes(key)) return { storage, sync: (run) => run() };

  const pending = [];
  return {
    async sync(run) {
      await store.query('INSERT INTO customer_feed_sources (source_key,activated_at) VALUES ($1,$2) ON CONFLICT DO NOTHING', [key, ctx.now()]);
      try { return await run(); }
      catch (error) {
        // Budget/lease pauses and cooldown checks aren't new failed reads. Never
        // forward a provider's free-form error (it can contain message text).
        if (!error.pending && !error.retryAt) {
          const reason = Number.isInteger(error.status) ? `HTTP ${error.status}` : 'sync failed';
          await store.query('UPDATE customer_feed_sources SET last_error=$2,last_error_at=$3 WHERE source_key=$1',
            [key, reason, ctx.now()]).catch(() => ctx.log('customer_feed_coverage_write_failed', { provider }));
        }
        throw error;
      }
    },
    capture(messages) {
      for (const message of messages) {
        pending.push({ provider, account: String(account), ...message });
      }
    },
    storage: {
      state: () => storage.state(),
      evidence: (windows) => storage.evidence(windows),
      // Ingestion also checkpoints partial scans (including cooldowns). Never
      // remove a thread from work.pending without saving its messages too.
      async checkpoint(state, publish) {
        if (!pending.length && !publish) return storage.checkpoint(state, publish);
        await store.tx(async (db) => {
          const at = ctx.now();
          if (pending.length) {
            const payload = JSON.stringify(pending);
            await db.query(`INSERT INTO customer_feed_outbox (source_key, observation, due_at, queued_at)
              SELECT $1, value, $3, $3 FROM jsonb_array_elements($2::jsonb) ON CONFLICT DO NOTHING`, [key, payload, at]);
          }
          await storageFor(db).checkpoint(state, publish);
          if (publish) await db.query('UPDATE customer_feed_sources SET last_ok_at=$2 WHERE source_key=$1', [key, at]);
        });
        pending.length = 0;
      },
    },
  };
}

export function customerFeedJob(provider) {
  return { name: 'customer-feed', everyMinutes: 1, async run(ctx) {
    const { CUSTOMER_FEED_URL: base, CUSTOMER_FEED_INTAKE_TOKEN: token } = process.env;
    const keys = accounts(ctx, provider);
    if (!base || !keys.length) return;
    if (!token) throw new Error('Customer feed intake token missing');
    // Reserve a batch and schedule its retry before doing I/O. A crash or lost
    // acknowledgement needs no lease cleanup. Never hold a transaction over HTTP.
    for (let batch = 0; batch < 20; batch++) {
      const { rows } = await ctx.store.query(`UPDATE customer_feed_outbox o SET attempts=attempts+1,
          due_at=$2::timestamptz + interval '1 minute' * power(2,least(attempts,6))
        WHERE o.id IN (
          SELECT id FROM customer_feed_outbox WHERE source_key=ANY($1::text[]) AND due_at <= $2
          ORDER BY due_at,id LIMIT 25 FOR UPDATE SKIP LOCKED)
        RETURNING o.id,o.observation`, [keys, ctx.now()]);
      // Include quiet accounts and rows in backoff. The final empty POST reports
      // the cleared backlog only after the preceding batch was acknowledged.
      const { rows: sources } = await ctx.store.query(`SELECT source_key,activated_at,last_ok_at,last_error,last_error_at,
          (SELECT min(queued_at) FROM customer_feed_outbox o WHERE o.source_key=s.source_key) AS oldest_unsent_at
        FROM customer_feed_sources s WHERE source_key=ANY($1::text[]) ORDER BY source_key`, [keys]);
      const response = await ctx.fetch(`${base.replace(/\/+$/, '')}/customer-feed/observations`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sources, observations: rows.map((r) => r.observation) }),
      });
      await response.body?.cancel();
      if (response.status !== 200) throw new Error(`Customer feed intake returned ${response.status}`);
      if (!rows.length) return;
      await ctx.store.query('DELETE FROM customer_feed_outbox WHERE id=ANY($1::bigint[])', [rows.map((r) => r.id)]);
    }
  } };
}
