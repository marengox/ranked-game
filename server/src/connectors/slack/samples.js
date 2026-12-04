// Made-up feed items, one of every kind, for the preview (server/scripts/slack-preview.js) and the formatter's tests.
// Players are the demo company's (Northwind Labs).
import { THEMES, themeBosses } from '../../game/shared/world.js';
import { itemView } from './detect.js';

const cleo = { id: 'cleo', name: 'Cleo' }, ben = { id: 'ben', name: 'Ben' }, ada = { id: 'ada', name: 'Ada' };
const ev = (n, player, event) => ({ type: 'event', key: `event:${player.id}:${event.ref}`, at: `2026-11-18T1${n}:00:00Z`, player, event: { title: null, size: null, stage: null, ...event } });

export function sampleContext(theme) {
  const boss = themeBosses(theme)[1];
  return {
    theme, boss: { id: boss.id, name: boss.name }, raidLp: 110, close: { time: '16:00', zone: 'America/Los_Angeles' },
    standings: [
      { id: 'ada', name: 'Ada', rankName: 'Platinum', rating: 171.3, place: 1 },
      { id: 'cleo', name: 'Cleo', rankName: 'Gold', rating: 112.4, place: 2 },
      { id: 'ben', name: 'Ben', rankName: 'Silver', rating: 80.1, place: 3 },
    ],
  };
}

// Every kind of item, in the theme. Keys differ per theme, so the phrasing differs too.
export function sampleItems(theme) {
  const [first, second, third] = themeBosses(theme);
  const t = (key) => `${key}:${theme}`;
  const player = (p, extra = {}) => ({ ...p, ...extra });
  const rank = itemView('gilded-aegis'), legendary = itemView(theme === 'haunted' ? 'soulreaper' : theme === 'glacier' ? 'winters-heart' : theme === 'meadow' ? 'verdant-wings' : 'mountain-heart');
  const day = (p, place, lp, gain, close, extra = {}) => ({ ...p, place, lp, gain, close, delta: Math.round((gain + close) * 100) / 100, raid: 0, rankName: 'Gold', from: null, rankUp: false, ...extra });
  const bossView = { id: second.id, name: second.name };
  return {
    'event-pr-L': { ...ev(1, cleo, { kind: 'pr', ref: 'northwind/app#412', size: 'L', title: 'Rebuild the sync engine <fast> & safe', lp: 6.7 }), key: t('event:cleo:northwind/app#412') },
    'event-pr-S': { ...ev(2, ben, { kind: 'pr', ref: 'northwind/api#77', size: 'S', title: 'Fix timezone bug in reports', lp: 1.3 }), key: t('event:ben:northwind/api#77') },
    'event-feature': { ...ev(3, ben, { kind: 'pr', ref: 'northwind/api#-5200', size: 'M', title: 'Streaming responses', lp: 3.9 }), key: t('event:ben:northwind/api#-5200') },
    'event-outreach-deal': { ...ev(4, ada, { kind: 'outreach', ref: 'contoso.example:deal', stage: 'deal', title: 'Contoso', lp: 8.2 }), key: t('event:ada:contoso.example:deal') },
    'event-outreach-reply': { ...ev(5, ada, { kind: 'outreach', ref: 'fabrikam.example:reply', stage: 'reply', title: 'Fabrikam', lp: 0.8 }), key: t('event:ada:fabrikam.example:reply') },
    promotion: { type: 'promotion', key: t('promo:1:cleo:2026-11-18:Gold'), at: '2026-11-18T20:00:00Z', player: cleo, from: 'Silver', rank: 'Gold', lp: 111.2, unlocks: [rank] },
    goal: { type: 'goal', key: t('goal:2026-11:abc'), at: '2026-11-18T20:00:00Z', month: '2026-11-01', theme, boss: bossView, goal: 'Sign 3 design partners', beaten: 2, total: 4 },
    boss: {
      type: 'boss', key: t('boss:2026-11'), absorbs: [], at: '2026-11-18T20:00:00Z', month: '2026-11-01', theme, boss: bossView,
      goals: ['Ship the new onboarding', 'Sign 3 design partners', 'Cut p95 latency to 300ms', 'Publish the changelog'],
      drops: [{ item: itemView('warden-bulwark'), players: [cleo, ben, ada] }],
    },
    item: { type: 'item', key: t('grant:ben:silver-greaves'), at: '2026-11-18T20:00:00Z', players: [ben], item: itemView('silver-greaves'), reason: 'Promoted to Silver' },
    daily: {
      type: 'daily', key: t('daily:2026-11-18'), at: '2026-11-19T00:00:00Z', day: '2026-11-18',
      players: [day(ada, 1, 171.3, 8.2, -1.4, { rankName: 'Platinum', from: 'Gold', rankUp: true }), day(cleo, 2, 112.4, 6.7, -2.2), day(ben, 3, 80.1, 0, -1.9)],
      mvp: [{ name: 'Ada', gain: 8.2 }], boss: { name: second.name, hp: 0.5, done: 2, total: 4, daysLeft: 12 },
    },
    'season-start': { type: 'season-start', key: t('season-start:2'), at: '2027-01-01T00:00:00Z', theme, season: { number: 2, name: 'Season 2', start: '2027-01-01', end: '2027-03-31' }, bosses: [first, second, third].map((b) => ({ id: b.id, name: b.name })), firstBoss: { id: first.id, name: first.name } },
    'season-end': {
      type: 'season-end', key: t('season-end:1'), at: '2026-12-26T00:00:00Z', theme, season: { number: 1, name: 'Season 1', start: '2026-10-16', end: '2026-12-31' },
      standings: [{ name: 'Ada', rankName: 'Platinum', rating: 171.3 }, { name: 'Cleo', rankName: 'Gold', rating: 112.4 }, { name: 'Ben', rankName: 'Silver', rating: 80.1 }],
      winners: [{ id: 'ada', name: 'Ada', rating: 171.3 }], legendary: [legendary], dinner: 'Ben',
    },
    month: { type: 'month', key: t('month:2026-12'), at: '2026-12-01T08:00:00Z', month: '2026-12-01', theme, boss: { id: second.id, name: second.name }, total: 4, prev: { boss: { id: first.id, name: first.name }, beaten: 3, total: 4 } },
  };
}

export const THEME_IDS = Object.keys(THEMES);
