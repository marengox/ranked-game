// Prints the Slack feed's messages for every kind and every theme, and renders them to an HTML mock.
//   node server/scripts/slack-preview.js                      samples for all themes + the demo board, HTML at <tmp>/slack-feed/preview.html
//   node server/scripts/slack-preview.js --theme glacier      one theme
//   node server/scripts/slack-preview.js --json               the raw payloads (what chat.postMessage receives), nothing else
//   node server/scripts/slack-preview.js --out <file>         another HTML path
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { formatItem, formatBatch } from '../src/connectors/slack/format.js';
import { sampleItems, sampleContext, THEME_IDS } from '../src/connectors/slack/samples.js';
import { detect, fold, contextOf } from '../src/connectors/slack/detect.js';
import { renderPage } from '../src/connectors/slack/mock.js';
import { demoBoard } from '../src/demo/demo.js';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1] ?? true; };
const themes = typeof flag('--theme') === 'string' ? [flag('--theme')] : THEME_IDS;
if (themes.some((t) => !THEME_IDS.includes(t))) { console.error(`Unknown theme. One of: ${THEME_IDS.join(', ')}`); process.exit(2); }
const out = typeof flag('--out') === 'string' ? flag('--out') : join(tmpdir(), 'slack-feed', 'preview.html');

const groups = [];
for (const theme of themes) {
  const ctx = sampleContext(theme);
  const items = Object.entries(sampleItems(theme));
  const messages = items.map(([label, item]) => ({ label, ...formatItem(item, ctx) }));
  const events = items.filter(([, i]) => i.type === 'event').map(([, i]) => i);
  messages.push({ label: 'batch (more than 8 events at once)', ...formatBatch(events, ctx) });
  groups.push({ title: `${theme} (samples)`, messages });
}
// The real detection and formatting on the demo board (Northwind Labs), so the preview also proves the board's shapes work.
const board = demoBoard();
const now = new Date(`${board.openDay}T12:00:00Z`);
const ctx = contextOf(board, { now });
const found = fold(detect(board, { now }).filter((i) => i.type !== 'event' || i.player.id === board.players[0].id).slice(0, 14));
groups.push({ title: `demo board (${ctx.theme}): detect() then format`, messages: found.map((item) => ({ label: item.type, ...formatItem(item, ctx) })) });

if (flag('--json')) { for (const g of groups) for (const m of g.messages) console.log(JSON.stringify({ group: g.title, label: m.label, text: m.text, blocks: m.blocks })); process.exit(0); }
for (const g of groups) {
  console.log(`\n=== ${g.title}`);
  for (const m of g.messages) console.log(`- [${m.label}] ${m.text.replace(/\n/g, '\n    ')}`);
}
await mkdir(dirname(out), { recursive: true });
await writeFile(out, renderPage(groups));
console.log(`\nHTML mock: ${out}`);
