// The rule book, generated from the active rules: the game's bundled book (rulebook.md is its template) with the numbers
// an admin can change filled in from rules.scoring (stage LP rules.outreach, PR sizes, social, attendance, raid, ranks),
// rules.tiers, the week close, the seasons and the product name.
// Served to the game at GET /play/api/rules (api/rules.js) and previewed in the admin. The game's bundled copy
// (game/src/hud/rules/rules.md) is renderRuleBook({ bundled: true }): regenerate it with `npm run rulebook -w server`.
import { readFileSync } from 'node:fs';
import { DEFAULT_RULES, DEFAULT_IMPACT_TIERS } from '../engine/rules.js';

const TEMPLATE = readFileSync(new URL('./rulebook.md', import.meta.url), 'utf8').replace(/^<!--[\s\S]*?-->\n/, '');
// The game draws the default ranks' emblems; a renamed rank keeps the emblem of its position.
const RANK_IDS = ['wood', 'iron', 'bronze', 'silver', 'gold', 'platinum', 'diamond', 'challenger'];
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const THEME_WORLDS = { haunted: 'Haunted tower', glacier: 'Frozen peak', meadow: 'Meadow route', volcano: 'Volcanic cavern' };

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim();
const num = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const lpText = (lp) => `${lp < 0 ? '−' : '+'}${num(Math.abs(lp))} LP`;

// '16:00' -> '4 pm', '09:30' -> '9:30 am', '00:00' -> '12 am'.
export function clockTime(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  if (h === 24) return 'midnight'; // a 24:00 close: the end of the day
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}
const dateText = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// scoring, tiers: the rules (defaults when missing). weekClose: { day, time }. seasons: [{ name, start, end, theme }].
// bundled: the game's built-in copy, which describes the default rules rather than the ones in force.
export function renderRuleBook({ scoring = DEFAULT_RULES, tiers = DEFAULT_IMPACT_TIERS, product = 'Ranked', weekClose = { day: 'friday', time: '17:00' }, seasons = [], bundled = false } = {}) {
  const rules = { ...DEFAULT_RULES, ...scoring };
  const stages = { ...DEFAULT_RULES.outreach, ...rules.outreach };
  const sizes = { ...DEFAULT_RULES.sizes, ...rules.sizes };
  const cardExample = `L PR ${lpText(sizes.L)}`;
  const ranks = rules.ranks;
  const tiersTable = ['| Tier | LP | What it means |', '| --- | --- | --- |', ...tiers.map((t) => `| ${cell(t.label)} | ${num(t.points)} | ${cell(t.description) || '-'} |`)].join('\n');
  const ranksTable = ['| Rank | From LP |', '| --- | --- |', ...ranks.map((name, i) => {
    const picture = RANK_IDS[i] ? `![rank:${RANK_IDS[i]}] ` : '';
    const from = i === 0 ? '0' : num(rules.bands[i - 1]);
    return `| ${picture}${cell(name)} | ${from}${i === ranks.length - 1 ? ', and first place' : ''} |`;
  })].join('\n');
  const seasonIntro = seasons.length
    ? ['Your admins set the seasons, and each has its own world, art and gear.', '',
      '| Season | Dates | World |', '| --- | --- | --- |',
      ...seasons.map((s) => `| ${cell(s.name)} | ${dateText(s.start)} to ${dateText(s.end)} | ${s.theme ? THEME_WORLDS[s.theme] : 'Follows the calendar'} |`),
      '', 'After the last season, seasons follow the calendar quarters. Each world below belongs to its quarter unless a season picks one.'].join('\n')
    : 'A season is one calendar quarter, and each has its own world, art and gear.';
  const cap = rules.social.dailyCap;
  const values = {
    product: cell(product) || 'Ranked',
    bookSource: bundled
      ? 'This book holds the rules as they are set by default; your admins can change the numbers.'
      : 'This book is written from the rules your admins have set, so every number in it is the one in force.',
    ...Object.fromEntries(['outreach', 'reply', 'meeting', 'qualified', 'deal'].map((k) => [`outreach.${k}`, num(stages[k])])),
    cardExample,
    raid: num(rules.raid),
    demotionBuffer: num(rules.demotionBuffer),
    'social.post': num(rules.social.post), 'social.substantial': num(rules.social.substantial),
    socialCap: `${(WORDS[cap] ?? num(cap)).toLowerCase()} post${cap === 1 ? '' : 's'}`,
    'attendance.graceMinutes': num(rules.attendance.graceMinutes), 'attendance.late': num(rules.attendance.late), 'attendance.absent': num(rules.attendance.absent),
    closeTime: clockTime(weekClose.time), closeDay: capital(weekClose.day),
    firstRank: cell(ranks[0]), secondRank: cell(ranks[1] ?? ranks[0]), lastRank: cell(ranks.at(-1)),
    rankCount: WORDS[ranks.length] ?? num(ranks.length),
    rankPictures: ranks.map((_, i) => (RANK_IDS[i] ? `![rank:${RANK_IDS[i]}](-)` : null)).filter(Boolean).join(' '),
    ranksTable, tiersTable, seasonIntro,
  };
  return TEMPLATE.replace(/\{\{([\w.]+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`rule book: no value for {{${key}}}`);
    return values[key];
  });
}
