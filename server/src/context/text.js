// Text helpers for the judge context: HTML to text, chunking, tokenising and clipping. No dependencies.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', hellip: '...', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', copy: '(c)', reg: '(R)', trade: '(TM)' };

export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

// Readable text from an HTML page: drops scripts, styles, navigation chrome and tags; keeps paragraphs and headings
// as lines. Returns { title, text }.
export function htmlToText(html) {
  const src = String(html ?? '');
  const title = decodeEntities((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(src)?.[1] ?? '').replace(/\s+/g, ' ').trim());
  let s = src
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg|head|nav|footer|iframe|form)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(p|div|section|article|main|header|li|ul|ol|tr|table|h[1-6]|blockquote|pre|dd|dt)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s)
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ')
    .split('\n').map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim()).filter(Boolean).join('\n');
  return { title, text: s };
}

// Normalises uploaded or fetched text: unix newlines, no control characters, at most one blank line in a row.
export const normalizeText = (s) => String(s ?? '')
  .replace(/\r\n?/g, '\n')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

// Cuts s to at most max characters, on a word boundary when one is near, marking the cut with an ellipsis.
export function clip(s, max) {
  const text = String(s ?? '');
  if (max <= 0) return '';
  if (text.length <= max) return text;
  if (max <= 1) return text.slice(0, max);
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${space > max * 0.5 ? cut.slice(0, space) : cut}…`;
}

// Splits text into chunks of about `size` characters along paragraph, then sentence, then word boundaries.
export function chunkText(text, { size = 1000, max = 600 } = {}) {
  const paragraphs = normalizeText(text).split(/\n\s*\n|\n(?=#{1,6} )/).map((p) => p.trim()).filter(Boolean);
  const pieces = [];
  for (const p of paragraphs) {
    if (p.length <= size) { pieces.push(p); continue; }
    let rest = p;
    while (rest.length > size) {
      const window = rest.slice(0, size);
      let at = Math.max(window.lastIndexOf('. '), window.lastIndexOf('\n'), window.lastIndexOf('? '), window.lastIndexOf('! '));
      if (at < size * 0.5) at = window.lastIndexOf(' ');
      if (at < size * 0.5) at = size - 1;
      pieces.push(rest.slice(0, at + 1).trim());
      rest = rest.slice(at + 1).trim();
    }
    if (rest) pieces.push(rest);
  }
  const chunks = [];
  let current = '';
  for (const piece of pieces) {
    if (current && current.length + piece.length + 2 > size) {
      chunks.push(current);
      current = piece;
    } else current = current ? `${current}\n\n${piece}` : piece;
    if (chunks.length >= max) break;
  }
  if (current && chunks.length < max) chunks.push(current);
  return chunks;
}

const STOPWORDS = new Set(('a an and are as at be been but by can could did do does for from had has have he her his how i if in into is it its '
  + 'just me more most my no not of on one or our out over she so some such than that the their them then there these they this to too '
  + 'up us was we were what when where which who why will with would you your yours about after all also any because before being between '
  + 'both each few further here him himself itself let only other own same should through under until very via while ours re fw fwd '
  + 'http https www com html pdf null true false undefined').split(' '));

// Lowercased words and numbers (any script), without stopwords and one-letter tokens; a plural "s" is folded.
export function tokenize(text) {
  const out = [];
  for (const m of String(text ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').matchAll(/[\p{L}\p{N}]+/gu)) {
    let t = m[0];
    if (t.length < 2 || t.length > 40 || STOPWORDS.has(t)) continue;
    if (t.length > 4 && t.endsWith('s') && !t.endsWith('ss')) t = t.slice(0, -1);
    out.push(t);
  }
  return out;
}

// Letters and digits only, for "does this text name that party" checks.
export const compact = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
