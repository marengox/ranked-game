// URL sources: fetch a public page (guarded, limited), turn it into text.
import { guardedGet } from './ssrf.js';
import { htmlToText, normalizeText } from './text.js';
import { ContextError } from './errors.js';

export const PAGE_LIMITS = { timeoutMs: 15_000, maxBytes: 2_000_000, maxChars: 200_000 };

// Returns { url, title, text, truncated }.
export async function fetchPage(url, { fetch, lookup, timeoutMs = PAGE_LIMITS.timeoutMs, maxBytes = PAGE_LIMITS.maxBytes } = {}) {
  const page = await guardedGet(url, { fetch, lookup, timeoutMs, maxBytes });
  const type = page.contentType.toLowerCase();
  let title = '';
  let text;
  if (type.includes('html') || (!type && /^\s*<(!doctype|html)/i.test(page.text))) ({ title, text } = htmlToText(page.text));
  else if (!type || type.startsWith('text/') || type.includes('markdown') || type.includes('json')) text = page.text;
  else throw new ContextError('unsupported', `Cannot read ${type.split(';')[0]} pages (HTML and plain text only)`);
  text = normalizeText(text);
  if (!text) throw new ContextError('empty', 'The page has no readable text');
  const truncated = page.truncated || text.length > PAGE_LIMITS.maxChars;
  return { url: page.url, title, text: text.slice(0, PAGE_LIMITS.maxChars), truncated };
}
