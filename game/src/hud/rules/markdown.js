// A small markdown renderer for the rule book (rules.md). Pure: no DOM, so node tests can run it.
//
// Supported: # / ## / ### headings, paragraphs, - and 1. lists, > asides, | tables | (with a --- row), **bold**, *italic*, `code`,
// a line of --- (a page break: the text goes on in the next column, the next page), [text](#chapter) links (jump to a chapter), and image directives ![kind:id](caption) that render the game's own art through the
// `directive(kind, id, caption, { block })` callback you pass in (the renderer does not know any art). A paragraph made only of
// directives becomes a figure row (block: true); inside text or a table cell a directive is inline (block: false).
//
//   const book = parseBook(md)                        { title, chapters: [{ id, title, tab, blocks }] }
//   renderChapter(chapter, { directive, index })      the chapter's HTML (heading, then the blocks; the first paragraph gets a drop cap)
//
// A chapter is a "## Title {#id "Tab label"}" section; whatever comes before the first ## (under the # title) is the first chapter.

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const DIRECTIVE = /!\[([a-z]+):([\w-]+)\](?:\(([^)]*)\))?/g;
const ONLY_DIRECTIVES = /^(?:\s*!\[[a-z]+:[\w-]+\](?:\([^)]*\))?\s*)+$/;
const HEADING = /^(#{1,3})\s+(.*?)\s*(?:\{#([\w-]+)(?:\s+"([^"]+)")?\})?\s*$/;
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---- blocks ----
function parseBlocks(lines) {
  const blocks = [];
  let i = 0;
  const isBlank = (l) => !l.trim();
  const startsBlock = (l) => HEADING.test(l) || /^-{3,}\s*$/.test(l) || /^\s*([-*]|\d+\.)\s+/.test(l) || /^>/.test(l) || /^\|/.test(l);
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) { i++; continue; }
    if (/^-{3,}\s*$/.test(line)) { blocks.push({ type: 'break' }); i++; continue; }
    const h = HEADING.exec(line);
    if (h) { blocks.push({ type: 'heading', level: h[1].length, text: h[2] }); i++; continue; }
    if (/^\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const rule = rows.length > 1 && /^[\s|:-]+$/.test(rows[1]);
      blocks.push({ type: 'table', head: rule ? cells(rows[0]) : null, rows: rows.slice(rule ? 2 : 0).map(cells) });
      continue;
    }
    if (/^\s*([-*])\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line), items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        let text = lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, '');
        while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines[i])) text += ' ' + lines[i++].trim();
        items.push(text);
      }
      blocks.push({ type: ordered ? 'ol' : 'ul', items });
      continue;
    }
    if (/^>/.test(line)) {
      const text = [];
      while (i < lines.length && /^>/.test(lines[i])) text.push(lines[i++].replace(/^>\s?/, ''));
      blocks.push({ type: 'aside', text: text.join(' ') });
      continue;
    }
    const text = [];
    while (i < lines.length && !isBlank(lines[i]) && !(text.length && startsBlock(lines[i]))) text.push(lines[i++].trim());
    const joined = text.join(' ');
    blocks.push(ONLY_DIRECTIVES.test(joined) ? { type: 'figures', text: joined } : { type: 'p', text: joined });
  }
  return blocks;
}

export function parseBook(source) {
  const lines = String(source).replace(/\r\n?/g, '\n').split('\n');
  let title = 'Rule book', current = null;
  const chapters = [], buffer = [];
  const flush = () => { if (current) { current.blocks = parseBlocks(buffer.splice(0)); chapters.push(current); } else buffer.length = 0; };
  for (const line of lines) {
    const h = HEADING.exec(line);
    if (h && h[1].length === 1 && !current) { title = h[2]; current = { id: h[3] ?? slug(h[2]), title: h[2], tab: h[4] ?? h[2], blocks: [] }; continue; }
    if (h && h[1].length === 2) { flush(); current = { id: h[3] ?? slug(h[2]), title: h[2], tab: h[4] ?? h[2], blocks: [] }; continue; }
    if (current) buffer.push(line);
  }
  flush();
  return { title, chapters };
}

// ---- inline ----
function inline(text, ctx) {
  const stash = [];
  const keep = (html) => `\u0000${stash.push(html) - 1}\u0000`;
  let s = String(text)
    .replace(/`([^`]+)`/g, (_, c) => keep(`<code>${esc(c)}</code>`))
    .replace(DIRECTIVE, (_, kind, id, caption) => keep(ctx.directive?.(kind, id, caption ?? '', { block: false }) ?? ''))
    .replace(/\[([^\]]+)\]\(#([\w-]+)\)/g, (_, label, to) => keep(`<a href="#${esc(to)}" data-go="${esc(to)}">${esc(label)}</a>`));
  s = esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\*)/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => stash[+n]);
}

function figures(text, ctx) {
  const items = [];
  text.replace(DIRECTIVE, (_, kind, id, caption) => { items.push(ctx.directive?.(kind, id, caption ?? '', { block: true }) ?? ''); return ''; });
  return `<div class="rb-figs">${items.join('')}</div>`;
}

function renderBlock(b, ctx) {
  switch (b.type) {
    case 'heading': return `<h${b.level} class="rb-h${b.level}">${inline(b.text, ctx)}</h${b.level}>`;
    case 'p': {
      if (ctx.first) {
        ctx.first = false;
        const m = /^([A-Za-z])([\s\S]*)$/.exec(b.text);
        if (m) return `<p class="rb-first"><span class="rb-cap" aria-hidden="true">${esc(m[1])}</span><span class="rb-sr">${esc(m[1])}</span>${inline(m[2], ctx)}</p>`;
      }
      return `<p>${inline(b.text, ctx)}</p>`;
    }
    case 'ul': case 'ol': return `<${b.type}>${b.items.map((t) => `<li>${inline(t, ctx)}</li>`).join('')}</${b.type}>`;
    case 'aside': return `<aside class="rb-aside">${inline(b.text, ctx)}</aside>`;
    case 'break': return '<div class="rb-pb" aria-hidden="true"></div>';
    case 'figures': return figures(b.text, ctx);
    case 'table': return `<table>${b.head ? `<thead><tr>${b.head.map((c) => `<th>${inline(c, ctx)}</th>`).join('')}</tr></thead>` : ''}<tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c, ctx)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    default: return '';
  }
}

export function renderChapter(chapter, { directive, index = 0, kicker = null } = {}) {
  const ctx = { directive, first: true };
  const head = `<header class="rb-head">${kicker ? `<span class="rb-kicker">${esc(kicker)}</span>` : ''}<h1>${esc(chapter.title)}</h1><i class="rb-orn" aria-hidden="true"></i></header>`;
  return head + chapter.blocks.map((b) => renderBlock(b, ctx)).join('');
}
