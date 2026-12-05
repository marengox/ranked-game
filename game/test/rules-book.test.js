// The rule book's markdown renderer (src/hud/rules/markdown.js) and its text (rules.md): every chapter parses, every directive resolves to
// something the game can draw, every chapter link points at a chapter. The numbers in the text are not tested.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseBook, renderChapter } from '../src/hud/rules/markdown.js';
import { ITEMS } from '../src/game/catalog.js';
import { BOSSES, PLAYERS } from '../src/game/world.js';

const source = readFileSync(new URL('../src/hud/rules/rules.md', import.meta.url), 'utf8');

test('the markdown renderer: headings, lists, tables, emphasis, links, directives and a drop cap', () => {
  const book = parseBook('# Title {#t "Tab"}\n\nHello **bold** and *it* and `code` & <b>.\n\n![rank:gold](Gold) ![boss:echo]\n\n- one\n- two\n\n| A | B |\n| --- | --- |\n| 1 | ![item:x] |\n\n## Next {#n}\n\n[go](#t)\n');
  assert.deepEqual(book.chapters.map((c) => [c.id, c.tab]), [['t', 'Tab'], ['n', 'Next']]);
  const seen = [];
  const html = renderChapter(book.chapters[0], { directive: (kind, id, caption, { block }) => { seen.push([kind, id, caption, block]); return `<i>${kind}</i>`; } });
  assert.match(html, /<span class="rb-cap" aria-hidden="true">H<\/span>/);
  assert.match(html, /<strong>bold<\/strong> and <em>it<\/em> and <code>code<\/code> &amp; &lt;b&gt;/);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(html, /<table><thead><tr><th>A<\/th><th>B<\/th><\/tr><\/thead><tbody><tr><td>1<\/td><td><i>item<\/i><\/td><\/tr><\/tbody><\/table>/);
  assert.deepEqual(seen, [['rank', 'gold', 'Gold', true], ['boss', 'echo', '', true], ['item', 'x', '', false]]);
  assert.match(renderChapter(book.chapters[1], {}), /<a href="#t" data-go="t">go<\/a>/);
});

test('rules.md: the chapters the game links to exist, and every picture directive names something real', () => {
  const book = parseBook(source);
  const ids = book.chapters.map((c) => c.id);
  for (const id of ['start', 'points', 'lp', 'ranks', 'raids', 'loot', 'seasons', 'home', 'auto']) assert.ok(ids.includes(id), 'chapter ' + id);
  const RANKS = ['wood', 'iron', 'bronze', 'silver', 'gold', 'platinum', 'diamond', 'challenger'];
  const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
  const FIGS = ['merge', 'envelope', 'clock'];
  const problems = [];
  for (const m of source.matchAll(/!\[([a-z]+):([\w-]+)\]/g)) {
    const [, kind, id] = m;
    const ok = { rank: RANKS.includes(id), rarity: RARITIES.includes(id), item: ITEMS.some((i) => i.id === id), boss: BOSSES.some((b) => b.id === id), player: PLAYERS.some((p) => p.id === id), fig: FIGS.includes(id), icon: ['dress', 'home', 'guestbook', 'work'].includes(id) }[kind];
    if (!ok) problems.push(m[0]);
  }
  assert.deepEqual(problems, []);
  for (const [, to] of source.matchAll(/\]\(#([\w-]+)\)/g)) assert.ok(ids.includes(to), 'link to ' + to);
});

test('the LP chapters tell the daily duels in plain words: no lanes, no formulas, no hidden MMR, no median, no slip', () => {
  const book = parseBook(source), lp = book.chapters.find((c) => c.id === 'lp'), start = book.chapters.find((c) => c.id === 'start');
  const words = (c) => renderChapter(c, { directive: () => '' }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const text = words(lp) + ' ' + words(book.chapters.find((c) => c.id === 'points')) + ' ' + words(start);
  assert.doesNotMatch(source, /\blanes?\b|engineers?\b|engineering/i, 'nobody has a lane');
  for (const idea of [/points add up/i, /duel/i, /each teammate/i, /average of your duels/i, /losses count/i, /stronger teammate/i, /no daily cap/i, /close line/i, /recent form/i, /PTO/, /Every season starts with placement/, /New players get their own placement/, /once per party/i]) assert.match(text, idea);
  for (const gone of [/\bmedian\b/i, /\byour gap\b/i, /\bslip/i, /pull(ed)? toward/i, /your level/i, /tasks add LP at once/i, /worth less each/i, /Placement is for new players/]) assert.doesNotMatch(source, gone);
  for (const hidden of [/half-life/i, /\bMMR\b/, /multiplier/i, /\bln\b|logarithm/i, /\bpar\b/i, /exponential/i, /target/i]) assert.doesNotMatch(words(lp), hidden);
});

test('the book\'s emblems: every chapter has one, each bakes to a sprite, and the CSS ornaments bake too', async () => {
  const { EMBLEMS, FALLBACK_EMBLEM, CHROME, svgUrl } = await import('../src/hud/rules/emblems.js');
  const ids = parseBook(source).chapters.map((c) => c.id);
  for (const id of ids) assert.ok(EMBLEMS[id], 'an emblem for chapter ' + id);
  assert.ok(EMBLEMS[FALLBACK_EMBLEM]);
  for (const [id, e] of Object.entries(EMBLEMS)) {
    const b = e.bake();
    assert.ok(b.w > 20 && b.h > 20 && b.col.filter(Boolean).length > 200, 'emblem ' + id + ' draws something');
    assert.ok(e.caption.length > 3, 'emblem ' + id + ' has a caption');
  }
  for (const [name, make] of Object.entries(CHROME)) {
    const b = make();
    assert.equal(b.col.length, b.w * b.h, name);
    assert.match(svgUrl(b), /^url\("data:image\/svg\+xml,/);
  }
});

test('planTail: a plate only where there is room for its frame and a readable emblem, a tailpiece where there is room for one', async () => {
  const { planTail } = await import('../src/hud/rules/emblems.js');
  const fs = 16, h = 38;
  assert.deepEqual(planTail({ free: 20, fs, h, plate: true }), { kind: 'none' });
  assert.deepEqual(planTail({ free: fs * 5, fs, h, plate: false }), { kind: 'flourish' });
  assert.equal(planTail({ free: 400, fs, h, plate: false }).kind, 'flourish', 'a page that is not the end of its chapter only gets the tailpiece');
  assert.deepEqual(planTail({ free: fs * 4.7 + h * 2, fs, h, plate: true }).kind, 'flourish', 'too small for the smallest emblem');
  const big = planTail({ free: 420, fs, h, plate: true });
  assert.equal(big.kind, 'plate');
  assert.ok(big.u >= 3 && big.u <= 6 && big.u * h + fs * 4.7 <= 420, 'the emblem and its frame fit');
});
