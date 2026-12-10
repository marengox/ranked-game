// The rule book (admin/rulebook.md filled by admin/rulebook.js) and the game's bundled copy (game/src/hud/rules/rules.md):
// the bundled copy is the template filled with the default rules, every admin-editable number comes from the rules, and
// the old models (slip, the pull toward a hidden level, the in-day curve, the old placement, the median and the gap) are gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderRuleBook, duelLp } from '../../src/admin/rulebook.js';
import { DEFAULT_RULES } from '../../src/engine/rules.js';

const BUNDLED = new URL('../../../game/src/hud/rules/rules.md', import.meta.url);
const TEMPLATE = readFileSync(new URL('../../src/admin/rulebook.md', import.meta.url), 'utf8');

test('the bundled rules are the template filled with the default rules (regenerate: npm run rulebook -w server)', () => {
  assert.equal(readFileSync(BUNDLED, 'utf8'), renderRuleBook({ bundled: true }));
});

test('the stage points table and the duel table come from the rules', () => {
  const rules = { ...DEFAULT_RULES, scale: 10, par: 5, duelLossWeight: 0.5, duelK: 0.5 };
  const md = renderRuleBook({ scoring: { outreach: { outreach: 2, reply: 4, meeting: 9, qualified: 16, deal: 41 }, scale: 10, par: 5 } });
  assert.doesNotMatch(md, /\{\{/);
  for (const [stage, points] of [['Outreach', 2], ['Reply', 4], ['Meeting', 9], ['Qualified', 16], ['Deal', 41]]) assert.match(md, new RegExp(`^\\| ${stage} \\| ${points} \\|`, 'm'));
  // a duel won by d pays scale · ln(1 + d / par); lost, the loss weight of that; a stronger teammate (one MMR scale) tilts both.
  assert.equal(duelLp(15, rules), 10 * Math.log(4));
  assert.equal(duelLp(-15, rules), -0.5 * 10 * Math.log(4));
  assert.equal(duelLp(15, rules, 1), 10 * Math.log(4) * Math.exp(0.5));
  assert.equal(duelLp(-15, rules, 1), -0.5 * 10 * Math.log(4) * Math.exp(-0.5));
  assert.match(md, /\| 15 points \| \+13\.9 LP \| −6\.9 LP \| \+22\.9 LP \| −4\.2 LP \|/);
  assert.match(md, /\*\*Losses count half\*\*/);
  assert.match(md, /\*\*Who you beat matters\.\*\*/);
  // other loss weights and no MMR weighting are said in words, and the table drops the stronger-teammate columns
  const flat = renderRuleBook({ scoring: { duelLossWeight: 1, duelK: 0 } });
  assert.match(flat, /\*\*Losses count in full\*\*/);
  assert.match(flat, /\*\*Who you beat does not matter\*\*/);
  assert.match(flat, /^\| Decided by \| Won \| Lost \|$/m);
  assert.match(renderRuleBook({ scoring: { duelLossWeight: 0.25 } }), /\*\*Losses count less\*\*: a duel lost by some points costs 25% of what/);
  assert.match(renderRuleBook({ scoring: { duelLossWeight: 0 } }), /\*\*Losses cost nothing\*\*/);
  // the card example is an L-sized PR with every teammate on zero
  assert.match(renderRuleBook({ bundled: true }), /like \*\*L PR \+51\.8 LP\*\*/);
  // The defaults fill the bundled book.
  const d = renderRuleBook();
  assert.match(d, new RegExp(`^\\| Deal \\| ${DEFAULT_RULES.outreach.deal} \\|`, 'm'));
  assert.match(d, /This book is written from the rules your admins have set/);
  assert.match(renderRuleBook({ bundled: true }), /This book holds the rules as they are set by default/);
});

test('every number the admins can change is a placeholder in the template', () => {
  const lp = TEMPLATE.slice(TEMPLATE.indexOf('{#lp '), TEMPLATE.indexOf('{#ranks '));
  const work = TEMPLATE.slice(TEMPLATE.indexOf('{#points '), TEMPLATE.indexOf('{#lp '));
  // Outside placeholders, the work and LP chapters hold no numbers: the worked examples are placeholders too.
  const strip = (s) => s.replace(/\{\{[\w.]+\}\}/g, '').replace(/\{#[\w-]+ "[^"]*"\}/g, '');
  assert.deepEqual([...strip(lp).matchAll(/\d+(\.\d+)?/g)].map((m) => m[0]), [], 'LP chapter: no fixed numbers');
  assert.deepEqual([...strip(work).matchAll(/\d+(\.\d+)?/g)].map((m) => m[0]), [], 'work chapter: no fixed numbers');
  for (const key of ['outreach.outreach', 'outreach.reply', 'outreach.meeting', 'outreach.qualified', 'outreach.deal', 'duelTable', 'lossRule', 'strengthRule', 'cardExample', 'placement', 'tiersTable', 'social.post', 'attendance.late', 'raid', 'demotionBuffer']) assert.ok(TEMPLATE.includes(`{{${key}}}`), key);
});

test('the book explains the daily duels in plain words, and the old models are gone', () => {
  const md = renderRuleBook({ bundled: true });
  for (const idea of [/\*\*duel\*\*/, /duel \*\*each teammate\*\*/, /\*\*average of your duels\*\*/, /draw worth nothing/, /each extra point is worth a little less/,
    /Beating a stronger teammate pays more, and losing to one costs less/, /Against a weaker teammate it is the other way round/, /who you beat does not matter yet/,
    /no daily cap/, /counting everyone still on zero/, /Weekends are game days/, /One close line/, /Only when you score/,
    /Late work counts today/, /\*\*PTO\*\*/, /out-of-office/, /Every season starts with placement/, /New players get their own placement/, /everyone kept their LP/,
    /Once per party/, /First to reach it/, /Once per signed document/, /LinkedIn/, /never as a deal/, /applies to work scored after it/]) assert.match(md, idea);
  for (const gone of [/\bmedian\b/i, /\bgap\b/i, /also depend on your recent form/, /\bslip/i, /pull(ed)? toward/i, /your level/i, /hidden level/i, /\bMMR\b/, /worth less each/i, /first task of a day pays/i, /Placement is for new players/, /bank a starting LP/, /once per prospect/i, /count per thread/i, /cooldown/i]) assert.doesNotMatch(md, gone);
});
