// The Slack feed's words (src/ranked/slack/format.js, themes.js): every kind in every theme, deterministic, safe, LP only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatItem, formatBatch, cleanText, esc, whatOf, fmtLp, pick } from '../../src/connectors/slack/format.js';
import { STYLE } from '../../src/connectors/slack/themes.js';
import { sampleItems, sampleContext, THEME_IDS } from '../../src/connectors/slack/samples.js';

const KINDS = Object.keys(sampleItems('haunted'));
// Slack's own limits for the blocks we use.
function assertBlockKit(blocks) {
  assert.ok(Array.isArray(blocks) && blocks.length >= 1 && blocks.length <= 50);
  for (const b of blocks) {
    assert.ok(['header', 'section', 'context'].includes(b.type), b.type);
    if (b.type === 'header') { assert.equal(b.text.type, 'plain_text'); assert.ok(b.text.text.length > 0 && b.text.text.length <= 150); }
    if (b.type === 'section') { assert.equal(b.text.type, 'mrkdwn'); assert.ok(b.text.text.length > 0 && b.text.text.length <= 3000); }
    if (b.type === 'context') { assert.ok(b.elements.length >= 1 && b.elements.length <= 10); for (const e of b.elements) assert.ok(e.text.length > 0 && e.text.length <= 3000); }
  }
}

test('every kind of message in every theme is a valid, short Block Kit message', () => {
  for (const theme of THEME_IDS) {
    const ctx = sampleContext(theme);
    const items = sampleItems(theme);
    for (const kind of KINDS) {
      const message = formatItem(items[kind], ctx);
      assert.ok(message.text.length > 0 && message.text.length <= 3000, `${theme} ${kind}`);
      assert.ok(message.line && !message.line.includes('\n'), `${theme} ${kind} line`);
      assertBlockKit(message.blocks);
      assert.ok(!/undefined|NaN|\{[A-Za-z]+\}/.test(JSON.stringify(message)), `${theme} ${kind}: ${message.text}`);
    }
  }
});

test('the style follows the theme: its icons, its label and its own phrasing', () => {
  for (const theme of THEME_IDS) {
    const style = STYLE[theme];
    const ctx = sampleContext(theme);
    const items = sampleItems(theme);
    assert.ok(formatItem(items['event-pr-L'], ctx).text.startsWith(style.icons.work), theme);
    assert.ok(formatItem(items['event-outreach-deal'], ctx).text.startsWith(style.icons.outreach), theme);
    assert.ok(formatItem(items.promotion, ctx).text.startsWith(style.icons.promo), theme);
    assert.ok(formatItem(items.boss, ctx).blocks[0].text.text.includes(style.icons.boss), theme);
    assert.ok(JSON.stringify(formatItem(items['event-pr-L'], ctx).blocks).includes(style.label), theme);
    assert.ok(formatItem(items['season-start'], ctx).blocks[0].text.text.includes(style.label), theme);
  }
  const text = (theme) => formatItem(sampleItems(theme)['event-pr-L'], sampleContext(theme)).text;
  assert.equal(new Set(THEME_IDS.map(text)).size, THEME_IDS.length);
});

test('the same item always says the same thing; different items vary', () => {
  for (const theme of THEME_IDS) {
    const ctx = sampleContext(theme);
    const item = sampleItems(theme)['event-pr-L'];
    assert.deepEqual(formatItem(item, ctx), formatItem(structuredClone(item), structuredClone(ctx)));
    const phrases = new Set();
    for (let i = 0; i < 40; i++) phrases.add(formatItem({ ...item, key: `event:cleo:northwind/x#${i}` }, ctx).text.split(':')[0]);
    assert.ok(phrases.size >= 3, `${theme}: only ${phrases.size} phrasings`);
    assert.ok(phrases.size <= STYLE[theme].work.length);
  }
  assert.equal(pick(['a', 'b', 'c'], 'k'), pick(['a', 'b', 'c'], 'k'));
});

test('an event reads like the example: who, what, the boss, the LP, the title', () => {
  const ctx = sampleContext('haunted');
  const { text, blocks } = formatItem({ ...sampleItems('haunted')['event-pr-L'], key: 'event:cleo:x#2' }, ctx);
  assert.match(text, /^⚔️ .*\*Cleo\*.* \*L PR\*.*: \+6\.7 LP · “Rebuild the sync engine &lt;fast&gt; &amp; safe”$/);
  assert.match(text, /Gatekeeper/);
  // The teammates' standing is on the card.
  const context = blocks.at(-1).elements.map((e) => e.text).join(' ');
  assert.match(context, /Ada Platinum · 171\.3 LP/);
  assert.match(context, /Cleo Gold · 112\.4 LP/);
  assert.match(context, /Ben Silver · 80\.1 LP/);
});

test('titles from the outside cannot break the message: escaped, one line, our markup removed, cut short', () => {
  assert.equal(esc('<a> & <!channel>'), '&lt;a&gt; &amp; &lt;!channel&gt;');
  const hostile = 'Fix <!channel> <@U123> <https://evil.example|click> & *bold* `code` ~strike~\nsecond line\u202e';
  const clean = cleanText(hostile);
  assert.ok(!/[<>]/.test(clean) && !clean.includes('\n') && !/[*`~]/.test(clean) && !clean.includes('\u202e'), clean);
  assert.match(clean, /&lt;!channel&gt;/);
  assert.ok(cleanText('x'.repeat(500)).length <= 91);
  for (const theme of THEME_IDS) {
    const item = { ...sampleItems(theme)['event-pr-L'], event: { ...sampleItems(theme)['event-pr-L'].event, title: hostile } };
    const message = formatItem(item, sampleContext(theme));
    const all = JSON.stringify(message);
    assert.ok(!all.includes('<!channel>') && !all.includes('<@U123>') && !all.includes('<https://'), all);
    // every < or > left in the text is the escaped form
    assert.ok(!/<(?!\/)/.test(message.text.replace(/&lt;/g, '')), message.text);
  }
  // goal text and item flavour go through the same cleaning
  const goal = formatItem({ ...sampleItems('meadow').goal, goal: '<!here> win' }, sampleContext('meadow'));
  assert.ok(!goal.text.includes('<!here>'));
});

test('only LP is shown, never points', () => {
  for (const theme of THEME_IDS) {
    const ctx = sampleContext(theme);
    for (const [kind, item] of Object.entries(sampleItems(theme))) {
      const message = formatItem(item, ctx);
      assert.ok(!/points?\b/i.test(JSON.stringify(message).replace(/pointer/g, '')), `${theme} ${kind}`);
      if (item.type === 'event') assert.match(message.text, /LP/);
    }
  }
  assert.equal(fmtLp(6.7345), '6.7');
  assert.equal(fmtLp(0.04), '0.04');
  assert.equal(fmtLp(0.055), '0.06');
  assert.equal(fmtLp(0.224), '0.22');
  assert.equal(fmtLp(0.996), '1.0');
  assert.equal(fmtLp(0.004), '0.0');
  assert.equal(whatOf({ kind: 'pr', ref: 'a/b#9', size: 'L' }), 'an *L PR*');
  assert.equal(whatOf({ kind: 'pr', ref: 'a/b#-9', size: 'M' }), 'an *M feature*');
  assert.equal(whatOf({ kind: 'outreach', ref: 'x:deal', stage: 'deal' }), 'a *deal*');
  assert.equal(whatOf({ kind: 'outreach', ref: 'x:qualified', stage: 'qualified' }), 'a *qualified lead*');
});

test('the daily recap shows each player\'s net LP (tasks and the close line), ranks, the MVP and the boss', () => {
  const ctx = sampleContext('glacier');
  const { blocks, text } = formatItem(sampleItems('glacier').daily, ctx);
  const all = blocks.map((b) => b.text?.text ?? b.elements?.map((e) => e.text).join(' ')).join('\n');
  assert.match(all, /Daily recap · Wed, Nov 18/);
  assert.match(all, /MVP: \*Ada\* \+8\.2 LP/);
  assert.match(all, /Ada\* ⬆️ Gold → \*Platinum\*/);
  assert.match(all, /\+6\.7 tasks · −2\.2 close = \*\+4\.5\*/);
  assert.match(all, /Ben\* Gold · 80\.1 LP: no tasks · −1\.9 close = \*−1\.9\*/);
  assert.match(all, /50% HP · 2\/4 goals · 12 days left/);
  assert.match(text, /Ada \+6\.8, Cleo \+4\.5, Ben −1\.9/);
});

test('the season messages are the big ones: a header, the theme, the boss line and the winner', () => {
  const start = formatItem(sampleItems('volcano')['season-start'], sampleContext('volcano'));
  assert.match(start.blocks[0].text.text, /Season 2 begins: Volcanic cavern/);
  assert.match(start.blocks[1].text.text, /back to \*0 LP\*/);
  assert.match(start.blocks[1].text.text, /The Crown → The Dragon → The Phoenix/);
  const end = formatItem(sampleItems('haunted')['season-end'], sampleContext('haunted'));
  assert.match(end.blocks[1].text.text, /\*Ada\* wins Season 1 with 171\.3 LP and takes the legendary \*Soulreaper\*/);
  assert.match(end.blocks[1].text.text, /Ben is buying dinner/);
  const month = formatItem(sampleItems('glacier').month, sampleContext('glacier'));
  assert.match(month.blocks[0].text.text, /December 2026: The Sphinx/);
  assert.match(month.blocks[1].text.text, /Last month: The Colossus got away \(3\/4 goals\)/);
});

test('many events become one combined message with a line each, and the extra are counted', () => {
  const ctx = sampleContext('meadow');
  const base = sampleItems('meadow')['event-pr-S'];
  const items = Array.from({ length: 30 }, (_, i) => ({ ...base, key: `event:ben:r#${i}`, event: { ...base.event, ref: `r#${i}`, title: `PR ${i}` } }));
  const message = formatBatch(items, ctx);
  assertBlockKit(message.blocks);
  assert.match(message.blocks[0].text.text, /30 things happened/);
  assert.equal(message.blocks[1].text.text.split('\n').length, 21);
  assert.match(message.blocks[1].text.text, /…and 10 more/);
});

test('social posts and attendance penalties are not announced as positive PR awards', () => {
  const ctx = sampleContext('haunted');
  const item = sampleItems('haunted')['event-pr-L'];
  const social = formatItem({ ...item, event: { kind: 'social', ref: 'post', title: 'Demo', lp: 2.5 } }, ctx);
  assert.match(social.text, /social post/);
  const attendance = formatItem({ ...item, event: { kind: 'attendance', ref: 'standup', title: 'Daily standup', lp: -3 } }, ctx);
  assert.match(attendance.text, /attendance penalty.*−3\.0 LP/);
  assert.doesNotMatch(attendance.text, /\+3\.0|PR/);
  const tinyLoss = formatItem({ ...item, event: { kind: 'outreach', stage: 'outreach', ref: 'x:outreach', title: 'Test', lp: -0.031 } }, ctx);
  assert.match(tinyLoss.text, /−0\.03 LP/);
  const smallGain = formatItem({ ...item, event: { kind: 'outreach', stage: 'outreach', ref: 'x:outreach', title: 'Test', lp: 0.055 } }, ctx);
  assert.match(smallGain.text, /\+0\.06 LP/);
});

test('the daily recap shows teammates\' progress lines apart from the tasks, only when there are some', () => {
  const ctx = sampleContext('glacier'), item = sampleItems('glacier').daily;
  const players = item.players.map((p, i) => (i === 0 ? { ...p, gain: p.gain + 0.4, drift: -0.4 } : p));
  const all = formatItem({ ...item, players }, ctx).blocks.map((b) => b.text?.text ?? b.elements?.map((e) => e.text).join(' ')).join('\n');
  assert.match(all, /tasks · −0\.40 teammates · [+−][\d.]+ close = /);
  assert.equal((all.match(/teammates/g) ?? []).length, 1, 'a day without the lines has no part for them');
});
