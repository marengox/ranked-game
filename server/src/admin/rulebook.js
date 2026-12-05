// The rule book, generated from the active rules: the game's bundled book (rulebook.md is its template) with the numbers
// an admin can change filled in from rules.scoring (the stage points rules.outreach, the duels' scale, par, loss weight
// and MMR weighting, placement, social, attendance, raid, ranks), rules.tiers, the week close, the seasons and the product name.
// Served to the game at GET /play/api/rules (api/rules.js) and previewed in the admin. The game's bundled copy
// (game/src/hud/rules/rules.md) is renderRuleBook({ bundled: true }): regenerate it with `npm run rulebook -w server`.
import { readFileSync } from 'node:fs';
import { DEFAULT_RULES, DEFAULT_IMPACT_TIERS } from '../engine/rules.js';
import { duel } from '../engine/scoring.js';

const TEMPLATE = readFileSync(new URL('./rulebook.md', import.meta.url), 'utf8').replace(/^<!--[\s\S]*?-->\n/, '');
// The game draws the default ranks' emblems; a renamed rank keeps the emblem of its position.
const RANK_IDS = ['wood', 'iron', 'bronze', 'silver', 'gold', 'platinum', 'diamond', 'challenger'];
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const THEME_WORLDS = { haunted: 'Haunted tower', glacier: 'Frozen peak', meadow: 'Meadow route', volcano: 'Volcanic cavern' };

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim();
const num = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const lpText = (lp) => `${lp < 0 ? '−' : '+'}${Math.abs(lp).toFixed(1)} LP`;

// The LP of one duel decided by d points (d < 0: lost), against a teammate `stronger` MMR steps (mmrScale each) above you
// (engine/scoring.js duel). The book's "stronger teammate" is one step.
export const duelLp = (d, rules, stronger = 0) => duel(d, { delta: stronger, k: rules.duelK }, rules);
// The worked example of a duel: a few margins, won and lost, against an equal and a stronger teammate.
const DUEL_MARGINS = [5, 15, 30, 60, 120];
const percent = (x) => `${num(Math.round(x * 1000) / 10)}%`;
// The loss weight in words.
function lossRule(weight) {
  if (weight === 0) return '**Losses cost nothing**: a lost duel takes no LP.';
  if (weight === 1) return '**Losses count in full**: a duel lost by some points costs what winning by as much would pay.';
  if (weight === 0.5) return '**Losses count half**: a duel lost by some points costs half of what winning by as much would pay.';
  return `**Losses count ${weight < 1 ? 'less' : 'more'}**: a duel lost by some points costs ${percent(weight)} of what winning by as much would pay.`;
}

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
  const weighted = rules.duelK > 0;
  const duelTable = [
    weighted ? '| Decided by | Won against an equal | Lost against an equal | Won against a stronger teammate | Lost against a stronger teammate |' : '| Decided by | Won | Lost |',
    weighted ? '| --- | --- | --- | --- | --- |' : '| --- | --- | --- |',
    ...DUEL_MARGINS.map((d) => `| ${d} points | ${[duelLp(d, rules), duelLp(-d, rules), ...(weighted ? [duelLp(d, rules, 1), duelLp(-d, rules, 1)] : [])].map(lpText).join(' | ')} |`)].join('\n');
  const strengthRule = weighted
    ? '**Who you beat matters.** The game keeps track of how strong each player\'s recent form is. Beating a stronger teammate pays more, and losing to one costs less. Against a weaker teammate it is the other way round: a win pays less, and a loss costs more.'
    : '**Who you beat does not matter**: a duel is worth the same against anyone.';
  // A card for an L-sized PR with every teammate still on zero (no one stronger or weaker yet).
  const cardExample = `L PR ${lpText(duelLp({ ...DEFAULT_RULES.sizes, ...rules.sizes }.L, rules))}`;
  const ranks = rules.ranks;
  const tiersTable = ['| Tier | Points | What it means |', '| --- | --- | --- |', ...tiers.map((t) => `| ${cell(t.label)} | ${num(t.points)} | ${cell(t.description) || '-'} |`)].join('\n');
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
    duelTable, lossRule: lossRule(rules.duelLossWeight), strengthRule, cardExample,
    raid: num(rules.raid),
    placement: num(rules.placement),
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
