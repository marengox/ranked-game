import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Node does not load CSS; exercise the actual card module with only that browser-only import removed.
const url = new URL('../src/hud/event-cards.js', import.meta.url);
const source = (await readFile(url, 'utf8')).replace("import './event-cards.css';", '')
  .replace("'./dom.js'", JSON.stringify(new URL('../src/hud/dom.js', import.meta.url).href));
const { lpText, cardHtml } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

test('attendance toast and accessible label show a single negative sign, never a positive award', () => {
  assert.equal(lpText(-1.8), '−1.8');
  assert.equal(lpText(6.7), '+6.7');
  assert.equal(lpText(0.055), '+0.06');
  assert.equal(lpText(-0.031), '−0.03');
  assert.equal(lpText(0.996), '+1.0');
  assert.equal(lpText(0), '+0.0');
  const html = cardHtml({ mine: true, player: 'ben', name: 'Ben', label: 'Attendance', title: 'Daily standup', lp: -3 });
  assert.match(html, /aria-label="Ben: Attendance Daily standup, −3.0 LP"/);
  assert.match(html, /class="ec-lp">−3.0/);
  assert.doesNotMatch(html, /\+-/);
});
