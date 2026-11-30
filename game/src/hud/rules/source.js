// Where the rule book's text comes from. The server may generate it from the company's rules (GET api/rules, relative, so
// /play/api/rules in production): either text/markdown, or JSON { markdown }. Anything else (no such route yet, an error, a
// timeout, text without a chapter) falls back to the bundled default book, rules.md, which describes the default rules.
// Pure (no DOM), so node tests cover it.

export const RULES_URL = 'api/rules';

export async function rulesSource({ fallback, fetchFn = (...a) => fetch(...a), timeoutMs = 4000 } = {}) {
  try {
    const response = await fetchFn(RULES_URL, { headers: { Accept: 'text/markdown, application/json' }, cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    if (!response?.ok) return fallback;
    const type = response.headers?.get?.('content-type') ?? '';
    const text = type.includes('json') ? (await response.json())?.markdown : await response.text();
    return typeof text === 'string' && /^# .+\{#[\w-]+/m.test(text) ? text : fallback;
  } catch {
    return fallback;
  }
}
