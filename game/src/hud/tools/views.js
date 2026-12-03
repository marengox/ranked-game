// Markup of the tools panel. Pure functions: state in, HTML string out (everything escaped). The controller (index.js)
// owns the state, the requests and the events; buttons carry data-act (+ data-* arguments) and the controller reads them.
// The pictures (portraits, rank gems) come in as st.art = { portrait(id), gem(rank) } so this file runs in node.
import { esc, UP, fmt } from '../dom.js';
import { uiIcon } from '../../assets/icons/ui.js';
import { dailyChartSvg, dayReadout, dayParts } from './chart.js';
import * as M from './model.js';
import { spotlight } from '../../data/stage-roster.js';

const link = (url, text) => (M.safeUrl(url) ? `<a class="tl-link" title="${esc(text)}" href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>` : `<span class="tl-link plain" title="${esc(text)}">${esc(text)}</span>`);
const chip = (text, tone = '') => `<span class="tl-chip ${tone}">${esc(text)}</span>`;
const loading = (what) => `<div class="tl-state" role="status"><span class="tl-spin" aria-hidden="true"></span>LOADING ${esc(UP(what))}</div>`;
const failed = (error, act) => `<div class="tl-state err" role="alert"><p>${esc(error)}</p><button type="button" class="tl-btn" data-act="${act}">TRY AGAIN</button></div>`;
const none = (text) => `<p class="tl-empty">${esc(text)}</p>`;
const card = (title, meta, body, cls = '') => `<section class="tl-card ${cls}"><h3><span>${esc(title)}</span>${meta ? `<small>${esc(meta)}</small>` : ''}</h3>${body}</section>`;

// ---- the frame ----
// Whose page: a button each for a small team. A bigger one gets buttons for the podium, the viewer and the open page, and a
// menu of everyone in standings order (it would otherwise be a row of forty names that runs out of the panel).
const SWITCH_MAX = 4;
const standing = (st) => [...st.board.players].sort((a, b) => (a.place ?? 1e9) - (b.place ?? 1e9) || (b.rating ?? 0) - (a.rating ?? 0));
function switchPlayers(st, p) {
  if (st.board.players.length <= SWITCH_MAX) return st.board.players;
  return spotlight(standing(st), { me: st.me, selected: { kind: 'player', id: p.id }, limit: 4 });
}
function pickMenu(st, p) {
  if (st.board.players.length <= SWITCH_MAX) return '';
  return `<select class="tl-pick" data-act="pick" aria-label="Open another player's page" title="Every player">
    <option value="">ALL ${st.board.players.length}…</option>${standing(st).map((o, i) => `<option value="${esc(o.id)}"${o.id === p.id ? ' disabled' : ''}>${i + 1}. ${esc(o.name)}</option>`).join('')}</select>`;
}

export function frame(st) {
  const p = M.playerOf(st.board, st.player);
  const mine = st.me === p.id;
  return `<section class="box tl" role="dialog" aria-modal="true" aria-label="${esc(p.name)}: daily LP, match history and work" style="--pc:var(--p-${esc(p.id)})">
    <header class="tl-head">
      <div class="tl-who"><span class="tl-face">${st.art.portrait(p.id)}</span>
        <div><h2>${esc(UP(p.name))}${mine ? ' (YOU)' : ''}</h2><p><span class="gem">${st.art.gem(p.rank)}</span>${esc(UP(p.rankName))} · ${fmt(p.rating, 1)} LP</p></div></div>
      <nav class="tl-switch" aria-label="Whose page">${switchPlayers(st, p).map((o) => `<button type="button" data-act="player" data-id="${esc(o.id)}" style="--pc:var(--p-${esc(o.id)})" aria-pressed="${o.id === p.id}" title="${esc(o.name)}'s page"><span class="tl-mini">${st.art.portrait(o.id)}</span>${esc(UP(o.name))}</button>`).join('')}${pickMenu(st, p)}</nav>
      <button type="button" class="tl-x" data-act="close" aria-label="Close the tools" title="Close (Esc)">X</button>
    </header>
    <div class="tl-tabs" role="tablist" aria-label="Tools">${M.TABS.map(([id, label]) => `<button type="button" role="tab" id="tl-tab-${id}" data-act="tab" data-tab="${id}" aria-selected="${st.tab === id}" aria-controls="tl-pane">${label}</button>`).join('')}
      ${st.demo ? '<span class="tl-demo" title="The board is made-up demo data">DEMO DATA</span>' : ''}</div>
    <div class="tl-pane" id="tl-pane" role="tabpanel" aria-labelledby="tl-tab-${st.tab}">${pane(st)}</div>
  </section>`;
}

const pane = (st) => (st.tab === 'weeks' ? weeksPane(st) : st.tab === 'history' ? historyPane(st) : workPane(st));

// ---- DAILY LP (the weeks tab): the numbers, the chart, the outreach heatmap ----
function weeksPane(st) {
  const p = M.playerOf(st.board, st.player), b = st.board;
  const next = p.next, last = p.days?.at(-1) ?? null, parts = last ? dayParts(last) : null;
  const gap = !next ? ['–', 'TOP RANK'] : next.gap <= 0 ? ['#1', `NEEDED FOR ${UP(next.rankName)}`] : [M.f1(next.gap), `TO ${UP(next.rankName)}`];
  const placing = Boolean(p.placing ?? last?.placing);
  const week = M.weekLp(p, b, b.openWeek);
  const stats = [
    ['RANK', `<span class="gem">${st.art.gem(p.rank)}</span>${esc(UP(p.rankName))}`],
    ['LP', M.rn(p.rating)],
    [gap[1], gap[0]],
    ['PLACE', `#${p.place}`],
    ['TODAY', !parts ? '–' : `<span class="${tone(parts.net)}">${M.signed(parts.net)}</span>`],
    ['FROM TASKS TODAY', parts?.gain === null || !parts ? '–' : `<span class="up">${M.lpCell(parts.gain)}</span>`],
    ['PENALTIES TODAY', `<span class="${tone(last?.penalty ?? 0)}">${M.lpCell(last ? last.penalty ?? 0 : null)}</span>`],
    ['SLIP TODAY', !parts || parts.slip === null ? '–' : placing ? 'NONE' : `<span class="dn">${M.signed(parts.slip)}</span>`],
    ['THIS WEEK', week.net === null ? '–' : `<span class="${tone(week.net)}">${M.signed(week.net)}</span>`],
    ['STATUS', placing ? 'PLACING' : p.atRisk ? 'AT RISK' : 'STEADY'],
  ];
  const day = st.readout ?? p.days?.at(-1)?.day;
  const wk = day ? M.weekOfDay(day, b) : null;
  const lefts = [card('DAILY LP', `${p.days?.length ?? 0} DAYS · WEEK ${b.season.weekNumber} OF ${b.season.totalWeeks}`,
    `<div class="tl-chartbox">${dailyChartSvg(p, b, { selected: st.readout })}</div>
     <div class="tl-legend"><span><i class="rating"></i>LP</span><span><i class="lane"></i>Tasks (a step up)</span><span><i class="decay"></i>Penalties (a step down)</span><span><i class="decay"></i>Slip (a slope down)</span><span><i class="raid"></i>Raid +${b.rules.raid}</span><span><i class="target"></i>Rank floors</span></div>
     <div class="tl-readrow"><p class="tl-read" aria-live="polite">${day ? penaltyReadout(p, b, day) : ''}</p>
     <div class="tl-btns">${day ? `<button type="button" class="tl-btn" data-act="open-day" data-day="${esc(day)}" title="Open that day in the match history">THAT DAY'S TASKS</button>` : ''}${wk ? `<button type="button" class="tl-btn" data-act="open-week" data-week="${esc(wk)}" title="Open that week in the WORK tab">THAT WEEK'S WORK</button>` : ''}</div></div>`, 'wide')];
  const right = [card('THE NUMBERS', '', `<dl class="tl-stats">${stats.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`)];
  right.push(card('OUTREACH SO FAR', '', seasonTotals(p)));
  const heat = card('WHAT YOU DID', 'CLICK A CELL FOR THE LIST', heatmap(st, p));
  return `<div class="tl-scroll"><div class="tl-grid"><div class="tl-col">${lefts.join('')}${heat}</div><div class="tl-col">${right.join('')}</div></div></div>`;
}
const tone = (x) => (x > 0.05 ? 'up' : x < -0.05 ? 'dn' : '');

// Initial render and chart interactions share one penalty-aware accounting formatter.
export const penaltyReadout = dayReadout;

// ---- MATCH HISTORY: tasks, penalties, slip and net, then the events with their signed LP ----
// The whole pane is one list that scrolls inside the fixed frame; the day the chart pointed at is marked.
function historyPane(st) {
  const p = M.playerOf(st.board, st.player), b = st.board;
  const placing = Boolean(p.placing ?? p.days?.at(-1)?.placing);
  const days = M.matchDays(p, b);
  const row = (d) => {
    const cells = d.gain === null ? ['<span class="dim">–</span>', '<span class="dim">–</span>'] : [`<span class="up">${M.lpCell(d.gain)}</span>`, d.placing ? '<span class="dim">PLACING</span>' : `<span class="dn">${M.signed(d.slip ?? 0)}</span>`];
    const tasks = d.events.map((e) => `<li><span class="what"><span class="k${e.kind === 'raid' ? ' raid' : ''}">${esc(UP(e.label))}</span><span class="t" title="${esc([e.title, M.SOURCES[e.source] ?? e.source, e.reason].filter(Boolean).join(' · '))}">${e.url ? link(e.url, e.title) : esc(e.title)}</span></span>${historyLp(e.lp)}</li>`).join('');
    const penalty = d.penalty < 0 ? `<li aria-label="Daily attendance penalties"><span class="what"><span class="k">PENALTIES</span><span class="t">Attendance total (included in net)</span></span>${historyLp(d.penalty)}</li>` : '';
    const raid = d.raid ? `<li><span class="what"><span class="k raid">RAID</span><span class="t">A month goal beaten, paid to the whole team</span></span><b class="up">+${M.f1(d.raid)}</b></li>` : '';
    const missingPenalty = d.penalty < 0 && !d.events.some((e) => e.kind === 'attendance') ? 'Earlier attendance penalties are not listed here.' : '';
    const note = d.gain !== null && d.gain > 0.05 && !d.listed ? 'Earlier tasks are not listed here.' : d.events.length || (d.gain ?? 0) > 0.05 ? '' : 'No tasks.';
    return `<article class="tl-day${d.today ? ' today' : ''}${st.focusDay === d.day ? ' focus' : ''}" data-day="${esc(d.day)}" role="listitem"><header><span class="d"><b>${esc(M.dayMonth(d.day).toUpperCase())}</b>${d.today ? '<em>TODAY</em>' : ''}</span>${cells[0]}${cells[1]}<span class="net ${tone(d.net)}">${M.signed(d.net ?? 0)}</span></header>${tasks || raid || penalty || note || missingPenalty ? `<ul>${penalty}${tasks}${raid}${missingPenalty ? `<li class="more"><span class="what"><span class="t">${esc(missingPenalty)}</span></span></li>` : ''}${note ? `<li class="more"><span class="what"><span class="t">${esc(note)}</span></span></li>` : ''}</ul>` : ''}</article>`;
  };
  const head = '<div class="tl-histhead" aria-hidden="true"><span>DAY AND TASKS</span><span>FROM TASKS</span><span>SLIP</span><span>NET</span></div>';
  const body = days.length ? `<div class="tl-scroll tl-hist" role="list" aria-label="Match history">${head}${days.map(row).join('')}</div>` : none('No days yet.');
  return `<section class="tl-card hist"><h3><span>MATCH HISTORY</span><small>${placing ? 'PLACING: NO SLIP YET' : 'NEWEST FIRST'}</small></h3>${body}</section>`;
}

// The history CSS colours all event amounts green; signed losses use the same theme's negative colour.
const historyLp = (lp) => `<b class="${tone(lp)}"${lp < 0 ? ' style="color:var(--dn)"' : ''}>${M.lpCell(lp)}</b>`;

function seasonTotals(p) {
  const totals = M.stageTotals(p);
  return `<table class="tl-table tight"><thead><tr><th></th><th class="num">COUNT</th></tr></thead><tbody>${M.STAGES.map(([stage, label]) => `<tr><td>${label}</td><td class="num">${totals[stage].n}</td></tr>`).join('')}</tbody></table>`;
}

function heatmap(st, p) {
  const cols = M.heatColumns(p, st.board), selected = st.week[p.id] ?? st.board.openWeek, stage = st.stage[p.id] ?? null;
  const head = cols.map((c) => (c.future ? `<span class="hh future">W${c.label}</span>` : `<button type="button" class="hh${c.week === selected ? ' on' : ''}" data-act="heat" data-week="${esc(c.week)}" aria-pressed="${c.week === selected && !stage}">W${c.label}</button>`)).join('');
  const rows = M.STAGES.map(([row, label]) => {
    const max = Math.max(1, ...cols.filter((c) => c.week).map((c) => M.stageCount(p, c.week, row)));
    return `<span class="hl">${label}</span>${cols.map((c) => {
      if (c.future) return '<i class="hc future"></i>';
      const n = M.stageCount(p, c.week, row), level = M.heatLevel(n, max), on = c.week === selected && stage === row;
      return `<button type="button" class="hc${on ? ' on' : ''}${level > 0.55 ? ' dark' : ''}" data-act="heat" data-week="${esc(c.week)}" data-stage="${row}" style="--level:${level}" aria-label="${label}, week ${c.label}: ${n}">${n || ''}</button>`;
    }).join('')}`;
  }).join('');
  const lp = `<span class="hl strong">LP</span>${cols.map((c) => `<span class="hp${c.open ? ' open' : ''}">${c.future ? '' : esc(c.lp)}</span>`).join('')}`;
  return `<div class="tl-heat" style="grid-template-columns:max-content repeat(${cols.length},minmax(0,1fr))"><span></span>${head}${rows}${lp}</div>`;
}

// ---- WORK: PRs, outreach, social posts and attendance; one read-only list at a time ----
function picker(st, p) {
  const b = st.board, options = M.weekOptions(p, b), week = st.week[p.id] ?? b.openWeek, i = options.indexOf(week);
  const menu = st.weekMenu ? `<div class="tl-menu" role="listbox" aria-label="Week">${options.map((w) => `<button type="button" role="option" data-act="week" data-week="${esc(w)}" aria-selected="${w === week}"><span>${esc(M.weekLabel(p, b, w))}</span><span class="d">${M.dayMonth(w)}</span></button>`).join('')}</div>` : '';
  return `<div class="tl-picker"><button type="button" class="tl-step" data-act="step" data-dir="1" aria-label="Earlier week" title="Earlier week"${i >= options.length - 1 ? ' disabled' : ''}>${uiIcon('chevronL')}</button>
    <button type="button" class="tl-cur" data-act="menu" aria-haspopup="listbox" aria-expanded="${st.weekMenu}"><span>${esc(UP(M.weekLabel(p, b, week)))}</span><small>${M.dayMonth(week)}</small><i aria-hidden="true">v</i></button>
    <button type="button" class="tl-step" data-act="step" data-dir="-1" aria-label="Later week" title="Later week"${i <= 0 ? ' disabled' : ''}>${uiIcon('chevronR')}</button>${menu}</div>`;
}

function workPane(st) {
  const p = M.playerOf(st.board, st.player), b = st.board, week = st.week[p.id] ?? b.openWeek;
  const w = st.work, ready = w.key === `${p.id}|${week}` && w.status === 'ready';
  const split = M.splitWork(ready ? w.data : null), kind = M.workKind(split, st.kind[p.id]);
  const kinds = kindSwitch(split, kind);
  let body = '';
  if (w.key !== `${p.id}|${week}` || w.status === 'loading') body = loading('work');
  else if (w.status === 'error') body = failed(w.error, 'retry-work');
  else {
    body = kind === 'pr' ? prWork(st, p, week, split.pr) : kind === 'outreach' ? outreachWork(st, p, week, split.outreach) : evidenceWork(p, kind, split[kind]);
  }
  const sum = ready ? M.weekSummary(p, b, week) : null;
  return `<div class="tl-bar">${picker(st, p)}${kinds}
    <button type="button" class="tl-step tl-refresh" data-act="refresh" aria-label="Refresh: fetch this week again" title="Refresh: fetch this week again">${uiIcon('refresh')}</button></div>
    ${sum ? `<p class="tl-sum" title="${esc(sum.text)} · ${esc(sum.value)}"><span>${esc(sum.text)}</span><b>${esc(sum.value)}</b></p>` : ''}
    ${body}`;
}

const why = (i) => [i.summary, i.reason, i.overrideReason ? `Corrected: ${i.overrideReason}` : '', i.note].filter(Boolean).map((t) => `<span class="tl-why">${esc(t)}</span>`).join('') || '<span class="tl-dim">–</span>';

// All four kinds are always available, including empty weeks. Each button counts what is under it.
function kindSwitch(split, kind) {
  const n = { pr: split.pr.items.filter((i) => i.kind === 'pr').length, outreach: split.outreach.items.filter((i) => i.points >= 0).length, social: split.social.items.length, attendance: split.attendance.items.length };
  return `<div class="tl-kinds" role="group" aria-label="Kind of work">${M.WORK_KINDS.map(([id, label]) => `<button type="button" class="tl-kind" data-act="kind" data-kind="${id}" aria-pressed="${id === kind}"><span>${label}</span><em>${n[id]}</em></button>`).join('')}</div>`;
}

function prWork(st, p, week, data) {
  const groups = M.repoGroups(data);
  if (!groups.length) return none('No pull requests this week.');
  const home = M.homeOrg(groups.map((g) => g.repo));
  const picked = groups.find((g) => g.repo === st.repo[p.id]) ?? null;
  const max = Math.max(1, ...groups.map((g) => g.sizes.L + g.sizes.M + g.sizes.S));
  const mix = (g) => `<span class="tl-mix" role="img" aria-label="The mix of large, medium and small PRs">${['L', 'M', 'S'].map((s) => (g.sizes[s] ? `<i class="s${s}" style="width:${g.sizes[s] / max * 100}%"></i>` : '')).join('')}</span>`;
  const sum = (f) => groups.reduce((n, g) => n + f(g), 0);
  const lpOf = (items) => M.sumLp(items.map((i) => M.lpOfItem(p, i)));
  const repoRows = `<tr class="${picked ? '' : 'on'}"><td><button type="button" class="tl-pick" data-act="repo" data-repo="" aria-pressed="${!picked}"><b>All repos</b><span>${groups.length} repo${groups.length === 1 ? '' : 's'}</span></button></td><td class="num">${sum((g) => g.prs)}</td><td class="num">${M.lpCell(lpOf(groups.flatMap((g) => g.items)))}</td></tr>${groups.map((g) => `<tr class="${picked?.repo === g.repo ? 'on' : ''}"><td><button type="button" class="tl-pick" data-act="repo" data-repo="${esc(g.repo)}" aria-pressed="${picked?.repo === g.repo}" title="${esc(g.repo)}"><b title="${esc(g.repo)}">${esc(M.repoLabel(g.repo, home))}</b><span>${esc(M.repoWhat(g))}</span>${mix(g)}</button></td><td class="num">${g.prs}</td><td class="num">${M.lpCell(lpOf(g.items))}</td></tr>`).join('')}`;
  const shown = picked ? [picked] : groups;
  const items = shown.flatMap((g) => g.items.map((i) => `<tr><td>${link(i.url, i.title)}${i.number < 0 ? chip('DIRECT COMMITS') : ''}</td><td>${why(i)}</td><td class="mid">${esc(i.type)}${i.reverted ? chip('REVERTED', 'dn') : i.shipConfirmed && i.kind === 'pr' ? chip('SHIPPED', 'up') : ''}</td><td class="dim when">${esc(M.whenPT(i.at))}</td><td class="num ${i.points < 0 ? 'dn' : ''}">${M.lpCell(M.lpOfItem(p, i))}</td></tr>`));
  const waiting = shown.flatMap((g) => g.waiting.map((x) => `<tr><td>${link(x.url, x.title)}</td><td>${x.judge_error ? `<span class="tl-why dn">${esc(x.judge_error)}</span>` : '<span class="tl-dim">With the judge</span>'}</td><td></td><td class="dim when">${esc(M.whenPT(x.merged_at))}</td><td class="num">–</td></tr>`));
  return `<div class="tl-split">
    <div class="tl-side"><div class="tl-scroll"><table class="tl-table repos"><colgroup><col><col style="width:46px"><col style="width:84px"></colgroup><thead><tr><th>REPO</th><th class="num">PRS</th><th class="num">LP</th></tr></thead><tbody>${repoRows}</tbody></table>
</div>${weekTally(data)}</div>
    <div class="tl-main"><h4>${esc(UP(picked ? picked.repo : 'All repos'))}<small>${esc(M.weekLabel(p, st.board, week))}</small></h4>
      <div class="tl-scroll"><table class="tl-table work"><thead><tr><th>PR</th><th>JUDGE'S REASONING</th><th class="mid">SIZE</th><th>WHEN</th><th class="num">LP</th></tr></thead><tbody>${[...items, ...waiting].join('') || '<tr><td colspan="5">None.</td></tr>'}</tbody></table></div></div>
  </div>`;
}

// Under the repo list: what the week was made of, by size, and what shipped. Fills the side column's foot.
function weekTally(data) {
  const t = M.weekBreakdown(data);
  const flags = [[t.shipped, 'SHIPPED', 'up'], [t.waiting, 'WITH THE JUDGE', ''], [t.reverted, 'REVERTED', 'dn']].filter(([n]) => n).map(([n, label, tone]) => chip(`${n} ${label}`, tone));
  return `<section class="tl-tally" aria-label="The week by size"><h4>THE WEEK BY SIZE</h4>
    <ul>${['L', 'M', 'S'].map((s) => `<li><i class="s${s}" aria-hidden="true"></i><span>${s} · ${esc(M.SIZE_NAMES[s])}</span><em>${t.sizes[s].n}</em></li>`).join('')}</ul>
    ${flags.length ? `<p class="tl-flags">${flags.join('')}</p>` : ''}</section>`;
}

// The week by stage, on top of the outreach list: four tiles that also filter it (press again to show everything).
function stageTiles(items, stage, p) {
  const t = M.weekStages(items);
  const lps = Object.fromEntries(M.STAGES.map(([s]) => [s, M.sumLp(items.filter((i) => i.stage === s && i.points >= 0).map((i) => M.lpOfItem(p, i)))]));
  return `<div class="tl-stages" role="group" aria-label="This week by stage">${M.STAGES.map(([s, label]) => `<button type="button" class="tl-stage stage-${s}" data-act="stage" data-stage="${s}" aria-pressed="${stage === s}" title="${stage === s ? 'Show every stage' : `Only ${label.toLowerCase()}`}"><span>${esc(UP(label))}</span><b>${t[s].n}</b><em>${M.lpCell(lps[s])}</em></button>`).join('')}</div>`;
}

function outreachWork(st, p, week, data) {
  if (!data.items.length) return none('No outreach this week.');
  const stage = st.stage[p.id] ?? null;
  const items = stage ? data.items.filter((i) => i.stage === stage) : data.items;
  const only = stage ? `<p class="tl-only">Only ${esc(M.STAGES.find(([x]) => x === stage)[1].toLowerCase())} <button type="button" class="tl-btn small ghost" data-act="stage-all">SHOW ALL</button></p>` : '';
  if (!items.length) return stageTiles(data.items, stage, p) + only + none(stage ? 'None this week.' : 'Nothing this week.');
  const rows = items.map((i) => {
    const taken = i.points < 0;
    return `<tr><td><span class="tl-prospect"><i aria-hidden="true">${esc((i.prospect ?? '?')[0].toUpperCase())}</i><span><b>${esc(i.prospect ?? i.title)}</b>${why(i)}</span></span></td>
      <td>${chip(taken ? `${i.type} taken back` : i.type, taken ? 'dn' : `stage-${i.stage ?? ''}`)}</td><td class="dim">${esc(M.SOURCES[i.source] ?? i.source ?? '')}</td><td class="dim">${esc(M.whenPT(i.at))}</td>
      <td class="num ${taken ? 'dn' : ''}">${taken ? '–' : M.lpCell(M.lpOfItem(p, i))}</td></tr>`;
  }).join('');
  return `${stageTiles(data.items, stage, p)}${only}<div class="tl-scroll"><table class="tl-table outreach"><thead><tr><th>PROSPECT</th><th>STAGE</th><th>SOURCE</th><th>WHEN</th><th class="num">LP</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// Social and attendance evidence use the same table, safe links and reasoning as existing work. Only actual scored LP is shown.
function evidenceWork(p, kind, data) {
  const attendance = kind === 'attendance';
  if (!data.items.length) return none(attendance ? 'No attendance penalties this week.' : 'No social posts this week.');
  const rows = data.items.map((i) => {
    const lp = M.lpOfItem(p, i);
    return `<tr><td>${link(i.url, i.title ?? (attendance ? 'Daily standup' : 'Social post'))}</td><td>${why(i)}</td>
      ${attendance ? `<td>${chip(i.type, 'dn')}</td>` : ''}<td class="dim">${esc(M.SOURCES[i.source] ?? i.source ?? '')}</td>
      <td class="dim when">${esc(M.whenPT(i.at))}</td><td class="num ${lp === null ? '' : tone(lp)}">${M.lpCell(lp)}</td></tr>`;
  }).join('');
  return `<div class="tl-scroll"><table class="tl-table work"><thead><tr><th>${attendance ? 'MEETING' : 'POST'}</th><th>REASON</th>${attendance ? '<th>ATTENDANCE</th>' : ''}<th>SOURCE</th><th>WHEN</th><th class="num">LP</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
