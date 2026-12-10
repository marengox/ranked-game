// Pure: a feed item (detect.js) → a Slack message { text, blocks, line }. No I/O, no clock, no randomness: the phrasing is
// picked from a hash of the item's key, so a retry says the same thing. Only LP is ever shown, never points.
//
//   formatItem(item, ctx) -> { text, blocks, line }     line: a one-line version, for a combined message
//   formatBatch(items, ctx) -> { text, blocks }
//   formatTest({ theme, product }) -> { text, blocks }      the admin page's 'send a test message'
//   ctx: { theme, boss: { name }, standings: [{ name, rankName, rating, place }], raidLp, close?: { time, zone } }
import { createHash } from 'node:crypto';
import { STYLE } from './themes.js';

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// A title from the outside (a PR title, a prospect, a goal) is untrusted: one line, none of our markup, escaped for Slack, cut short.
export function cleanText(value, max = 90) {
  let s = String(value ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length > max) s = `${s.slice(0, max - 1).trimEnd()}…`;
  return esc(s.replace(/\*/g, '∗').replace(/`/g, "'").replace(/~/g, '∼'));
}
const plain = (s) => String(s).replace(/[*_~`]/g, '');

export const pick = (pool, key, salt = '') => pool[createHash('sha256').update(`${key}|${salt}`).digest().readUInt32BE(0) % pool.length];
const fill = (template, values) => template.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? `{${name}}`);

export const fmtLp = (x) => {
  const a = Math.abs(Number(x)) || 0;
  return a >= 0.005 && a < 0.995 ? a.toFixed(2) : a.toFixed(1);
};
const gainLp = (x) => `+${fmtLp(x)}`;
const signedLp = (x) => (x < 0 && Math.abs(x) >= 0.005 ? `−${fmtLp(x)}` : `+${fmtLp(x)}`);
const MEDALS = ['🥇', '🥈', '🥉'];
const bold = (s) => `*${esc(s)}*`;
const section = (text) => ({ type: 'section', text: { type: 'mrkdwn', text } });
const header = (text) => ({ type: 'header', text: { type: 'plain_text', text: text.slice(0, 150), emoji: true } });
const context = (...texts) => ({ type: 'context', elements: texts.filter(Boolean).map((text) => ({ type: 'mrkdwn', text })) });
const the = (name) => String(name).replace(/^The /, 'the ');
const foeValues = (boss) => ({ foe: esc(the(boss.name)), Foe: esc(boss.name) });
const styleOf = (item, ctx) => STYLE[item.theme ?? ctx.theme] ?? STYLE.haunted;

// "🥇 Cleo Gold · 112.4 LP" for each player, best first: where everyone stands as of the sync that saw the event.
export const standingsLine = (standings) => (standings ?? []).map((p, i) => `${MEDALS[i] ?? '▫️'} ${esc(p.name)} ${esc(p.rankName)} · ${fmtLp(p.rating)} LP`).join('   ');
const footer = (item, ctx, extra = null) => context(extra, standingsLine(ctx.standings), `_${esc(styleOf(item, ctx).label)}_`);

// "an *L PR*", "a *deal*": what the event was, with its article.
export function whatOf(event) {
  const direct = Number(String(event.ref).split('@')[0].split('#')[1]) < 0;
  const noun = direct ? 'feature' : 'PR';
  if (event.kind === 'outreach') {
    if (event.stage === 'outreach') return 'an *outreach*';
    const stage = { reply: 'reply', meeting: 'meeting', qualified: 'qualified lead', deal: 'deal' }[event.stage] ?? 'outreach step';
    return `a *${stage}*`;
  }
  if (event.kind === 'social') return 'a *social post*';
  if (event.kind === 'attendance') return 'a *standup penalty*';
  if (event.kind === 'ship') return 'a *customer ship*';
  if (event.kind === 'override') return 'a *corrected ruling*';
  if (['S', 'M', 'L'].includes(event.size)) return `an *${event.size} ${noun}*`;
  return `a *${noun}*`;
}

function formatEvent(item, ctx) {
  const style = styleOf(item, ctx);
  const { event } = item;
  if (event.kind === 'attendance') {
    const title = event.title ? ` · “${cleanText(event.title)}”` : '';
    const line = `${style.icons.work} ${bold(item.player.name)} receives a *standup attendance penalty*: ${signedLp(event.lp)} LP${title}`;
    return { text: line, line, blocks: [section(line), footer(item, ctx)] };
  }
  const outreach = event.kind === 'outreach';
  const sentence = fill(pick(outreach ? style.outreach : style.work, item.key), { who: bold(item.player.name), what: whatOf(event), ...foeValues(ctx.boss) });
  const title = event.title ? ` · “${cleanText(event.title)}”` : '';
  // An event line can lose LP too, when the team has pulled ahead by then.
  const line = `${outreach ? style.icons.outreach : style.icons.work} ${sentence}: ${signedLp(event.lp)} LP${title}`;
  return { text: line, line, blocks: [section(line), footer(item, ctx)] };
}

const unlockLine = (u) => `${u.rarity ? `${u.rarity} ` : ''}${u.slot ?? 'item'}`;
function formatPromotion(item, ctx) {
  const style = styleOf(item, ctx);
  const sentence = fill(pick(style.promo, item.key), { who: bold(item.player.name), rank: esc(item.rank) });
  const line = `${style.icons.promo} ${sentence}${item.from ? ` (from ${esc(item.from)})` : ''} · ${fmtLp(item.lp)} LP`;
  const unlocks = (item.unlocks ?? []).map((u) => `🎁 Unlocked *${esc(u.name)}* (${unlockLine(u)})`);
  return { text: line, line, blocks: [section([line, ...unlocks].join('\n')), footer(item, ctx)] };
}

const raidLine = (ctx) => (ctx.raidLp ? `+${ctx.raidLp} LP for everyone` : null);
function formatGoal(item, ctx) {
  const style = styleOf(item, ctx);
  const sentence = fill(pick(style.goal, item.key), { goal: cleanText(item.goal, 110), ...foeValues(item.boss) });
  const line = `${style.icons.goal} ${sentence}${raidLine(ctx) ? ` · ${raidLine(ctx)}` : ''}`;
  const progress = item.total ? `${item.beaten}/${item.total} goals beaten · ${esc(item.boss.name)}` : null;
  return { text: line, line, blocks: [section(line), footer(item, ctx, progress)] };
}

const dropLines = (drops) => drops.map((d) => `🎁 *${esc(d.item.name)}* (${unlockLine(d.item)}) for ${d.players.map((p) => esc(p.name)).join(', ')}`);
function formatBoss(item, ctx) {
  const style = styleOf(item, ctx);
  const sentence = fill(pick(style.boss, item.key), foeValues(item.boss));
  const goals = item.goals.slice(0, 6).map((g) => `✅ ${cleanText(g, 100)}`);
  const more = item.goals.length > 6 ? [`…and ${item.goals.length - 6} more`] : [];
  const lines = [`Every goal this month is beaten${raidLine(ctx) ? `: ${raidLine(ctx)} per goal` : ''}.`, ...goals, ...more, ...dropLines(item.drops ?? [])];
  const line = `${style.icons.boss} ${sentence}`;
  const title = plain(fill(pick(style.boss, item.key), { foe: the(item.boss.name), Foe: item.boss.name }));
  return { text: line, line, blocks: [header(`${style.icons.boss} ${title}`), section(lines.join('\n')), footer(item, ctx)] };
}

function formatItem_(item, ctx) {
  const style = styleOf(item, ctx);
  const names = item.players.map((p) => p.name);
  const who = item.players.length >= 3 ? 'The whole team' : names.join(' and ');
  const sentence = fill(pick(style.item, item.key), { who: bold(who), item: esc(item.item.name) });
  const line = `${style.icons.item} ${sentence} · ${unlockLine(item.item)}`;
  const flavour = item.item.flavor ? `_${cleanText(item.item.flavor, 120)}_` : null;
  return { text: line, line, blocks: [section(line), footer(item, ctx, flavour)] };
}

const dayLabel = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthLabel = (month) => new Date(`${month.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const hpBar = (hp) => { const full = Math.round((1 - hp) * 10); return '▰'.repeat(full) + '▱'.repeat(10 - full); };
// A boss's health, as the daily recap shows it. boss: { name, hp (0..1 or null), done, total, daysLeft }.
export function bossLine(boss, style) {
  if (!boss) return null;
  const bar = boss.hp === null || boss.hp === undefined ? 'no goals yet' : `${hpBar(boss.hp)} ${Math.round(boss.hp * 100)}% HP`;
  return `${style.icons.boss} *${esc(boss.name)}* · ${bar}${boss.total ? ` · ${boss.done}/${boss.total} goals` : ''}${boss.daysLeft !== null && boss.daysLeft !== undefined ? ` · ${boss.daysLeft} days left` : ''}`;
}

function formatDaily(item, ctx) {
  const style = styleOf(item, ctx);
  const rows = item.players.map((p, i) => {
    const segs = [];
    if (p.gain) segs.push(`${signedLp(p.gain)} tasks`);
    else if (p.drift || p.close || p.penalty < 0) segs.push('no tasks');
    if (p.drift) segs.push(`${signedLp(p.drift)} teammates`);
    if (p.close) segs.push(`${signedLp(p.close)} close`);
    if (p.penalty < 0) segs.push(`${signedLp(p.penalty)} attendance`);
    const parts = [segs.length ? `${segs.join(' · ')} = *${signedLp(p.delta)}*` : 'quiet day'];
    if (p.raid > 0) parts.push(`+${p.raid} raid`);
    const rank = p.from && p.from !== p.rankName ? ` ${p.rankUp ? '⬆️' : '⬇️'} ${esc(p.from)} → *${esc(p.rankName)}*` : ` ${esc(p.rankName)}`;
    return `${MEDALS[i] ?? '▫️'} *${esc(p.name)}*${rank} · ${fmtLp(p.lp)} LP: ${parts.join(' · ')}`;
  });
  const mvp = item.mvp?.length ? `${style.icons.mvp} MVP: *${item.mvp.map((m) => esc(m.name)).join(' & ')}* ${gainLp(item.mvp[0].gain)} LP` : null;
  const blocks = [header(`${style.icons.daily} Daily recap · ${dayLabel(item.day)}`), section([esc(pick(style.daily, item.key)), mvp].filter(Boolean).join('\n')), section(rows.join('\n'))];
  const boss = bossLine(item.boss, style);
  if (boss) blocks.push(section(boss));
  const closed = ctx.close?.time ? ` · the day closed at ${esc(ctx.close.time)}${ctx.close.zone ? ` (${esc(ctx.close.zone)})` : ''}` : '';
  blocks.push(context(`_${esc(style.label)}${closed}_`));
  return {
    text: `${style.icons.daily} Daily recap ${dayLabel(item.day)}: ${item.players.map((p) => `${p.name} ${signedLp(p.delta)}`).join(', ')}`,
    line: `${style.icons.daily} Daily recap ${dayLabel(item.day)}`, blocks,
  };
}

function formatSeasonStart(item, ctx) {
  const style = styleOf(item, ctx);
  const lines = [
    `*${esc(pick(style.seasonStart, item.key))}.* The new theme is *${esc(style.label)}*.`,
    'Everyone is back to *0 LP* and starts again in Wood.',
    `${style.icons.boss} Bosses this season: ${item.bosses.map((b) => esc(b.name)).join(' → ')}`,
  ];
  if (item.firstBoss) lines.push(`${style.icons.boss} First up: *${esc(item.firstBoss.name)}*`);
  const line = `${style.icons.season} ${esc(item.season.name)} begins: ${esc(style.label)}`;
  return { text: line, line, blocks: [header(`${style.icons.season} ${plain(item.season.name)} begins: ${plain(style.label)}`), section(lines.join('\n')), context(`_${esc(style.label)}_`)] };
}

function formatSeasonEnd(item, ctx) {
  const style = styleOf(item, ctx);
  const rows = item.standings.map((p, i) => `${MEDALS[i] ?? '▫️'} *${esc(p.name)}* ${esc(p.rankName)} · ${fmtLp(p.rating)} LP`);
  const lines = [`*${esc(pick(style.seasonEnd, item.key))}.*`];
  const names = item.winners.map((w) => esc(w.name)).join(' & ');
  if (item.winners.length) {
    const legendary = (item.legendary ?? []).map((l) => `*${esc(l.name)}* (${unlockLine(l)})`);
    lines.push(`${style.icons.mvp} *${names}* ${item.winners.length > 1 ? 'win' : 'wins'} ${esc(item.season.name)} with ${fmtLp(item.winners[0].rating)} LP${legendary.length ? ` and ${item.winners.length > 1 ? 'take' : 'takes'} the legendary ${legendary.join(', ')}` : ''}.`);
  } else lines.push('Nobody got above 0 LP: no winner this season.');
  lines.push('', ...rows);
  if (item.dinner) lines.push('', `🍝 ${esc(item.dinner)} is buying dinner.`);
  const line = `${style.icons.season} ${esc(item.season.name)} is over${item.winners.length ? `: ${names} wins` : ''}`;
  return { text: line, line, blocks: [header(`🏆 ${plain(item.season.name)} is over`), section(lines.join('\n')), context(`_${esc(style.label)}_`)] };
}

function formatMonth(item, ctx) {
  const style = styleOf(item, ctx);
  const sentence = fill(pick(style.month, item.key), foeValues(item.boss));
  const lines = [`${style.icons.month} *${sentence}.* A new month, a new boss.`];
  lines.push(item.total ? `${item.total} goal${item.total === 1 ? '' : 's'} to beat to bring ${esc(the(item.boss.name))} down.` : 'No goals set for this month yet: the boss waits.');
  if (item.prev) lines.push(`Last month: ${esc(item.prev.boss.name)} ${item.prev.total && item.prev.beaten === item.prev.total ? 'fell' : 'got away'} (${item.prev.beaten}/${item.prev.total} goals).`);
  return {
    text: `${style.icons.month} ${sentence.replace(/[*_]/g, '')}`, line: `${style.icons.month} ${sentence}`,
    blocks: [header(`${style.icons.month} ${monthLabel(item.month)}: ${plain(item.boss.name)}`), section(lines.join('\n')), context(`_${esc(style.label)}_`)],
  };
}

const FORMATTERS = {
  event: formatEvent, promotion: formatPromotion, goal: formatGoal, boss: formatBoss, item: formatItem_,
  daily: formatDaily, 'season-start': formatSeasonStart, 'season-end': formatSeasonEnd, month: formatMonth,
};
export function formatItem(item, ctx) {
  const format = FORMATTERS[item.type];
  if (!format) throw new Error(`No formatter for ${item.type}`);
  const message = format(item, ctx);
  return { ...message, text: message.text.slice(0, 3000) };
}

// Many small things at once → one message: a header and one line each, the rest counted.
export const MAX_BATCH_LINES = 20;
export function formatBatch(items, ctx) {
  const style = STYLE[ctx.theme] ?? STYLE.haunted;
  const lines = items.map((item) => formatItem(item, ctx).line);
  const shown = lines.slice(0, MAX_BATCH_LINES).map((l) => `• ${l}`);
  if (lines.length > MAX_BATCH_LINES) shown.push(`…and ${lines.length - MAX_BATCH_LINES} more`);
  const title = `${style.icons.team} ${items.length} things happened since the last update`;
  const body = shown.join('\n');
  return { text: `${title}\n${body}`.slice(0, 3000), blocks: [header(title), section(body.slice(0, 2900)), footer({ theme: ctx.theme }, ctx)] };
}

// The admin's test message: proves the token, the scope and the channel, in the season's voice.
export function formatTest({ theme = 'haunted', product = 'Ranked' } = {}) {
  const style = STYLE[theme] ?? STYLE.haunted;
  const line = `${style.icons.team} *${esc(product)}* is connected: game news will be posted in this channel.`;
  return { text: plain(line), blocks: [section(line), context(`_${esc(style.label)} · a test message from the admin page_`)] };
}
