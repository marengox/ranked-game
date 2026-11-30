// SVG uploads are checked, not rewritten: anything that can run code or load something from elsewhere is refused.
// Served SVGs also get a locked-down Content-Security-Policy (see api/branding.js), so this is the first of two layers.

const RULES = [
  [/<!DOCTYPE|<!ENTITY/i, 'must not declare a DOCTYPE or entities'],
  [/<\?xml-stylesheet/i, 'must not reference a stylesheet'],
  [/<\s*(?:[a-z][\w.-]*:)?script\b/i, 'must not contain scripts'],
  [/<\s*(?:[a-z][\w.-]*:)?foreignObject\b/i, 'must not contain foreignObject'],
  [/<\s*(?:[a-z][\w.-]*:)?(?:iframe|embed|object|audio|video|handler|listener)\b/i, 'must not embed other content'],
  [/[\s"'/]on[a-z]+\s*=/i, 'must not contain event handlers'],
  [/javascript:|vbscript:/i, 'must not contain script URLs'],
  [/@import/i, 'must not import stylesheets'],
];

// Attributes that point somewhere: only same-document references (#id) are allowed.
const HREF = /(?:^|[\s"'])(?:[a-z][\w.-]*:)?(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;

const local = (ref) => ref.trim().startsWith('#');

// Returns null when the SVG is acceptable, else the reason it is refused.
export function checkSvg(buffer) {
  const text = buffer.toString('utf8');
  if (text.includes('\uFFFD')) return 'must be UTF-8 text';
  if (!/<svg[\s>]/i.test(text)) return 'is not an SVG image';
  for (const [pattern, reason] of RULES) if (pattern.test(text)) return reason;
  for (const m of text.matchAll(HREF)) if (!local(m[1] ?? m[2] ?? m[3] ?? '')) return 'must not reference external resources';
  for (const m of text.matchAll(CSS_URL)) if (!local(m[1] ?? m[2] ?? m[3] ?? '')) return 'must not reference external resources';
  return null;
}
