// The rule book (admin/rulebook.md filled by admin/rulebook.js) and the game's bundled copy (game/src/hud/rules/rules.md):
// the bundled copy is the template filled with the default rules, every admin-editable number comes from the rules, and
// the old model (slip, the pull toward a hidden level, the in-day curve, the old placement) is gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderRuleBook, curveLp } from '../../src/admin/rulebook.js';
import { DEFAULT_RULES } from '../../src/engine/rules.js';

const BUNDLED = new URL('../../../game/src/hud/rules/rules.md', import.meta.url);
const TEMPLATE = readFileSync(new URL('../../src/admin/rulebook.md', import.meta.url), 'utf8');

test('the bundled rules are the template filled with the default rules (regenerate: npm run rulebook -w server)', () => {
  assert.equal(readFileSync(BUNDLED, 'utf8'), renderRuleBook({ bundled: true }));
});

test('the stage points table and the curve come from the rules', () => {
  const md = renderRuleBook({ scoring: { outreach: { outreach: 2, reply: 4, meeting: 9, qualified: 16, deal: 41 }, scale: 10, par: 5 } });
  assert.doesNotMatch(md, /\{\{/);
  for (const [stage, points] of [['Outreach', 2], ['Reply', 4], ['Meeting', 9], ['Qualified', 16], ['Deal', 41]]) assert.match(md, new RegExp(`^\\| ${stage} \\| ${points} \\|`, 'm'));
  // f(gap) = scale · ln(1 + gap / par), both ways.
  assert.equal(curveLp(15, { scale: 10, par: 5 }), 10 * Math.log(4));
  assert.equal(curveLp(-15, { scale: 10, par: 5 }), -10 * Math.log(4));
  assert.match(md, /\| 15 points \| \+13\.9 LP \| −13\.9 LP \|/);
  // The defaults fill the bundled book.
  const d = renderRuleBook();
  assert.match(d, new RegExp(`^\\| Deal \\| ${DEFAULT_RULES.outreach.deal} \\|`, 'm'));
  assert.match(d, /This book is written from the rules your admins have set/);
  assert.match(renderRuleBook({ bundled: true }), /This book holds the rules as they are set by default/);
});

test('every number the admins can change is a placeholder in the template', () => {
  const lp = TEMPLATE.slice(TEMPLATE.indexOf('{#lp '), TEMPLATE.indexOf('{#ranks '));
  const work = TEMPLATE.slice(TEMPLATE.indexOf('{#points '), TEMPLATE.indexOf('{#lp '));
  // Outside placeholders, the work and LP chapters hold no numbers but the curve's worked example (15 points).
  const strip = (s) => s.replace(/\{\{[\w.]+\}\}/g, '').replace(/\{#[\w-]+ "[^"]*"\}/g, '');
  assert.deepEqual([...strip(lp).matchAll(/\d+(\.\d+)?/g)].map((m) => m[0]), ['15', '15', '6.7'], 'LP chapter: only the worked examples');
  assert.deepEqual([...strip(work).matchAll(/\d+(\.\d+)?/g)].map((m) => m[0]), [], 'work chapter: no fixed numbers');
  for (const key of ['outreach.outreach', 'outreach.reply', 'outreach.meeting', 'outreach.qualified', 'outreach.deal', 'curveTable', 'placement', 'tiersTable', 'social.post', 'attendance.late', 'raid', 'demotionBuffer']) assert.ok(TEMPLATE.includes(`{{${key}}}`), key);
});

test('the book explains the median model in plain words, and the old model is gone', () => {
  const md = renderRuleBook({ bundled: true });
  for (const idea of [/\bmedian\b/, /\*\*gap\*\*/, /no daily cap/, /counting everyone still on zero/, /Weekends are game days/, /One close line/, /Only when you score/,
    /Late work counts today/, /\*\*PTO\*\*/, /out-of-office/, /Every season starts with placement/, /New players get their own placement/, /everyone kept their LP/,
    /Once per party/, /First to reach it/, /Once per signed document/, /LinkedIn/, /never as a deal/, /applies to work scored after it/]) assert.match(md, idea);
  assert.equal(md.match(/also depend on your recent form/g)?.length, 1, 'one line on recent form');
  for (const gone of [/\bslip/i, /pull(ed)? toward/i, /your level/i, /hidden level/i, /\bMMR\b/, /worth less each/i, /first task of a day pays/i, /Placement is for new players/, /bank a starting LP/, /once per prospect/i, /count per thread/i, /cooldown/i]) assert.doesNotMatch(md, gone);
});

test('per-kind normalisation is explained only when it is on, with its window from the rules', () => {
  const off = renderRuleBook({ bundled: true });
  assert.doesNotMatch(off, /Every kind of work weighs the same/);
  assert.match(off, /there is no daily cap\.\n- A \*\*game day\*\*/, 'off, the list reads as before');
  const on = renderRuleBook({ scoring: { normalize: { enabled: true, windowDays: 21, minActiveDays: 5 } } });
  assert.match(on, /there is no daily cap\.\n- \*\*Every kind of work weighs the same\.\*\* .* over the previous 21 days,/);
  assert.doesNotMatch(on, /\{\{/);
});
