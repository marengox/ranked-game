// Keyword retrieval over the context chunks: BM25 in plain JS (no embeddings, no extension). The index is built once
// per change of the sources and kept in memory by the provider.
import { tokenize } from './text.js';

const K1 = 1.2;
const B = 0.75;

// docs: [{ text, ... }]. Returns { size, search(query, { limit }) -> [{ doc, score }] }; query is text or tokens.
export function buildIndex(docs) {
  const postings = new Map(); // term -> [[docIndex, tf]]
  const lengths = [];
  docs.forEach((doc, i) => {
    const tokens = tokenize(doc.text);
    lengths.push(tokens.length);
    const tf = new Map();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const [t, n] of tf) {
      if (!postings.has(t)) postings.set(t, []);
      postings.get(t).push([i, n]);
    }
  });
  const N = docs.length;
  const avg = N ? lengths.reduce((a, b) => a + b, 0) / N || 1 : 1;
  const idf = (t) => {
    const n = postings.get(t)?.length ?? 0;
    return Math.log(1 + (N - n + 0.5) / (n + 0.5));
  };
  return {
    size: N,
    search(query, { limit = 8 } = {}) {
      const terms = [...new Set(Array.isArray(query) ? query : tokenize(query))];
      const scores = new Map();
      for (const t of terms) {
        const list = postings.get(t);
        if (!list) continue;
        const w = idf(t);
        for (const [i, tf] of list) {
          const s = w * (tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * lengths[i]) / avg));
          scores.set(i, (scores.get(i) ?? 0) + s);
        }
      }
      return [...scores].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, limit).map(([i, score]) => ({ doc: docs[i], score }));
    },
  };
}

// Fields of an event that describe what it is about. Identifiers, URLs, timestamps and hashes add noise.
const SKIP = new Set(['id', 'ref', 'url', 'link', 'at', 'ts', 'sha', 'hash', 'player', 'playerid', 'kind', 'source', 'stage', 'created_at', 'updated_at', 'merged_at', 'date', 'avatar', 'html_url', 'diff', 'patch']);

export function eventText(event, max = 4000) {
  const parts = [];
  let size = 0;
  const walk = (v, depth) => {
    // Deep enough to reach the messages of a conversation (event.conversations[i].messages[j].text).
    if (size >= max || depth > 5 || v == null) return;
    if (typeof v === 'string') {
      if (/^https?:\/\//.test(v) || /^[0-9a-f]{20,}$/i.test(v)) return;
      parts.push(v.slice(0, max - size));
      size += v.length + 1;
    } else if (Array.isArray(v)) v.slice(0, 50).forEach((x) => walk(x, depth + 1));
    else if (typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!SKIP.has(k.toLowerCase())) walk(x, depth + 1);
  };
  walk(event, 0);
  return parts.join('\n').slice(0, max);
}

// The query for an event: its most frequent meaningful words (title words count double).
export function queryOf(event, { terms = 30 } = {}) {
  const counts = new Map();
  const add = (text, weight) => { for (const t of tokenize(text)) counts.set(t, (counts.get(t) ?? 0) + weight); };
  add(typeof event?.title === 'string' ? event.title : typeof event?.subject === 'string' ? event.subject : '', 2);
  add(eventText(event), 1);
  return [...counts].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, terms).map(([t]) => t);
}
