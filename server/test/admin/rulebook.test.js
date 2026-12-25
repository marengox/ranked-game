// The rule book (admin/rulebook.md filled by admin/rulebook.js) and the game's bundled copy (game/src/hud/rules/rules.md):
// the bundled copy is the template filled with the default rules, every admin-editable number comes from the rules, and
// the old models (duels, MMR, placement, slip, hidden level) are gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderRuleBook } from '../../src/admin/rulebook.js';
import { DEFAULT_RULES } from '../../src/engine/rules.js';

const BUNDLED = new URL('../../../game/src/hud/rules/rules.md', import.meta.url);
const TEMPLATE = readFileSync(new URL('../../src/admin/rulebook.md', import.meta.url), 'utf8');

test('the bundled rules are the template filled with the default rules (regenerate: npm run rulebook -w server)', () => {
  assert.equal(readFileSync(BUNDLED, 'utf8'), renderRuleBook({ bundled: true }));
});

test('the stage points table and card example come from the rules', () => {
  const md = renderRuleBook({ scoring: { outreach: { outreach: 2, reply: 4, meeting: 9, qualified: 16, deal: 41 }, sizes: { none: 0, S: 2, M: 5, L: 12 } } });
  assert.doesNotMatch(md, /\{\{/);
  for (const [stage, points] of [['Outreach', 2], ['Reply', 4], ['Meeting', 9], ['Qualified', 16], ['Deal', 41]]) assert.match(md, new RegExp(`^\\| ${stage} \\| ${points} \\|`, 'm'));
  assert.match(md, /like \*\*L PR \+12 LP\*\*/);
  assert.match(renderRuleBook({ bundled: true }), /like \*\*L PR \+8 LP\*\*/);
  const d = renderRuleBook();
  assert.match(d, new RegExp(`^\\| Deal \\| ${DEFAULT_RULES.outreach.deal} \\|`, 'm'));
  assert.match(d, /This book is written from the rules your admins have set/);
  assert.match(renderRuleBook({ bundled: true }), /This book holds the rules as they are set by default/);
});

test('every number the admins can change is a placeholder in the template', () => {
  const lp = TEMPLATE.slice(TEMPLATE.indexOf('{#lp '), TEMPLATE.indexOf('{#ranks '));
  const work = TEMPLATE.slice(TEMPLATE.indexOf('{#points '), TEMPLATE.indexOf('{#lp '));
  const strip = (s) => s.replace(/\{\{[\w.]+\}\}/g, '').replace(/\{#[\w-]+ "[^"]*"\}/g, '');
  assert.deepEqual([...strip(lp).matchAll(/\d+(\.\d+)?/g)].map((m) => m[0]), [], 'LP chapter: no fixed numbers');
  assert.deepEqual([...strip(work).matchAll(/\d+(\.\d+)?/g)].map((m) => m[0]), [], 'work chapter: no fixed numbers');
  for (const key of ['outreach.outreach', 'outreach.reply', 'outreach.meeting', 'outreach.qualified', 'outreach.deal', 'cardExample', 'tiersTable', 'social.post', 'attendance.late', 'raid', 'demotionBuffer']) assert.ok(TEMPLATE.includes(`{{${key}}}`), key);
});

test('the book explains the pure points race in plain words, and the old models are gone', () => {
  const md = renderRuleBook({ bundled: true });
  for (const idea of [/\*\*pure points race\*\*/, /no duels/, /no hidden ratings/, /no placement phase/, /no daily cap/, /Weekends are game days/, /Late work counts today/, /Once per party/, /Each player's own exchange/, /Once per counterparty/, /Once per signed document/, /LinkedIn/, /never as a deal/, /applies to work scored after it/]) assert.match(md, idea);
  for (const gone of [/\bmedian\b/i, /\bMMR\b/, /\bduel\b/i, /Teammates' progress/, /One close line/, /Every season starts with placement/, /\bslip/i, /hidden level/i, /cooldown/i]) assert.doesNotMatch(md, gone);
});
