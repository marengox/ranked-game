// Shared by the Gmail and Unipile ingestion adapters. Only the sender uses HTTP.
const accounts = (ctx, provider) => (ctx?.settings?.customerFeedAccounts ?? []).map((id) =>
  `${provider}:${provider === 'gmail' ? id.trim().toLowerCase() : id.trim()}`);

export function customerFeed(ctx, provider, account, store, storageFor) {
  const key = `${provider}:${account}`;
  const storage = storageFor(store);
  if (!process.env.CUSTOMER_FEED_URL || !accounts(ctx, provider).includes(key)) return { storage };

  const pending = [];
  return {
    async activate() {
      await store.query('INSERT INTO customer_feed_sources VALUES ($1,$2) ON CONFLICT DO NOTHING', [key, ctx.now()]);
    },
    capture(messages) {
      for (const message of messages) {
        if (!message.provider_message_id || !message.source_time) throw new Error('Missing customer feed message identity or time');
        pending.push({ provider, account, ...message });
      }
    },
    storage: {
      state: () => storage.state(),
      evidence: (windows) => storage.evidence(windows),
      // Ingestion also checkpoints partial scans (including cooldowns). Never
      // remove a thread from work.pending without saving its messages too.
      async checkpoint(state, publish) {
        if (!pending.length) return storage.checkpoint(state, publish);
        await store.tx(async (db) => {
          // PostgreSQL jsonb cannot represent NULs found in some message bodies.
          const payload = JSON.stringify(pending, (_, v) => typeof v === 'string' ? v.replaceAll('\0', '') : v);
          await db.query(`INSERT INTO customer_feed_outbox (source_key, observation, due_at)
            SELECT $1, value, $3 FROM jsonb_array_elements($2::jsonb) ON CONFLICT DO NOTHING`,
          [key, payload, ctx.now()]);
          await storageFor(db).checkpoint(state, publish);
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
        FROM customer_feed_sources s WHERE s.source_key=o.source_key AND o.id IN (
          SELECT id FROM customer_feed_outbox WHERE source_key=ANY($1::text[]) AND due_at <= $2
          ORDER BY due_at,id LIMIT 25 FOR UPDATE SKIP LOCKED)
        RETURNING o.id,o.observation,s.source_key,s.activated_at`, [keys, ctx.now()]);
      if (!rows.length) return;
      const sources = new Map();
      for (const { source_key, activated_at } of rows) sources.set(source_key, { source_key, activated_at });
      const response = await ctx.fetch(`${base.replace(/\/+$/, '')}/customer-feed/observations`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sources: [...sources.values()], observations: rows.map((r) => r.observation) }),
      });
      await response.body?.cancel();
      if (response.status !== 200) throw new Error(`Customer feed intake returned ${response.status}`);
      await ctx.store.query('DELETE FROM customer_feed_outbox WHERE id=ANY($1::bigint[])', [rows.map((r) => r.id)]);
    }
  } };
}
