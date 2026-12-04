// Writes the game's bundled rule book (game/src/hud/rules/rules.md): the template admin/rulebook.md filled with the
// default rules. Run after editing the template or the default rules: npm run rulebook -w server.
import { writeFileSync } from 'node:fs';
import { renderRuleBook } from '../src/admin/rulebook.js';

const target = new URL('../../game/src/hud/rules/rules.md', import.meta.url);
writeFileSync(target, renderRuleBook({ bundled: true }));
console.log(`wrote ${target.pathname}`);
