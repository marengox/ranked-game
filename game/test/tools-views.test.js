// The tools' markup: what each tab shows (it is read only), with every piece of server text escaped (src/hud/tools/views.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from '../src/data/fixture.json' with { type: 'json' };
import { frame } from '../src/hud/tools/views.js';
import { dailyChartSvg, dayReadout } from '../src/hud/tools/chart.js';
import { UI_ICONS, uiIcon } from '../src/assets/icons/ui.js';

const board = fixture.board;
const week = (items, waiting = []) => ({ key: '', status: 'ready', data: { week: board.openWeek, items, waiting }, error: '' });
const state = (over) => {
  const st = { art: { portrait: (id) => `<i data-p="${id}"></i>`, gem: (r) => `<i data-g="${r}"></i>` }, board, me: 'cleo', demo: false, player: 'cleo', tab: 'work', week: {}, repo: {}, stage: {}, kind: {}, work: week([]), weekMenu: false, readout: null, busy: new Set(), errors: {}, notice: null, dialog: null, syncing: false, ...over };
  st.work.key = `${st.player}|${st.week[st.player] ?? board.openWeek}`;
  return st;
};
const pr = (over = {}) => ({ kind: 'pr', repo: 'a/b', number: 1, player: 'cleo', title: 'T', url: 'https://github.com/a/b/pull/1', type: 'M', points: 3, ...over });
const buttons = (html, text) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].filter((m) => m[1].trim() === text).length;

test('the tools are read only: no button, form or field that writes, on any tab, for anyone', () => {
  const items = [pr(), pr({ number: 2, shipClaimed: true }), pr({ number: 3, shipConfirmed: true })];
  const adaItems = [{ kind: 'prospect', stage: 'reply', type: 'Reply', points: 1, prospect: 'a.example', at: '2026-11-17T10:00:00Z' }];
  for (const html of [
    frame(state({ work: week(items) })), frame(state({ me: 'ben', work: week(items) })), frame(state({ tab: 'weeks' })), frame(state({ me: 'ben', tab: 'weeks' })),
    frame(state({ me: 'ada', player: 'ada', work: week(adaItems) })), frame(state({ me: 'ada', player: 'ada', tab: 'weeks' })),
  ]) {
    for (const gone of ['CLAIM SHIPPED', 'CONFIRM SHIPPED', 'CHANGE SIZE', 'OVERRULE', 'SYNC NOW', 'REMOVE', 'EXCLUDE', 'EXCUSE THIS WEEK', 'UNDO THE EXCUSE', 'SEND TO THE JUDGE']) assert.equal(buttons(html, gone), 0, gone);
    assert.doesNotMatch(html, /<form|<input|<textarea|<select|data-act="(claim-shipped|confirm|size|overrule|sync|unexclude|unexcuse|excuse-submit|claim-submit)"/);
    assert.doesNotMatch(html, /NOT PROSPECTS|CLAIM A QUALIFIED|EXCUSE A WEEK|data-tab="inbox"/);
  }
});

test('history stays visible: a shipped PR keeps its badge, a claim that was never confirmed shows nothing', () => {
  const html = frame(state({ work: week([pr({ shipConfirmed: true }), pr({ number: 2, shipClaimed: true })]) }));
  assert.equal((html.match(/tl-chip up">SHIPPED/g) ?? []).length, 1);
  assert.doesNotMatch(html, /CLAIMED/);
});

test('everything the server says is escaped', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const html = frame(state({ me: 'ben', work: week([pr({ title: evil, summary: evil, reason: evil, overrideReason: evil, url: 'javascript:alert(1)' })], [{ repo: 'a/b', number: 9, title: evil, url: 'javascript:1', judge_error: evil }]) }));
  assert.ok(!html.includes('<img'), 'no raw tag got through');
  assert.ok(!html.includes('href="javascript'), 'no javascript: link');
});

test('DAILY LP shows the same outreach cards for every player, including zero outreach', () => {
  for (const who of ['cleo', 'ben', 'ada']) {
    const noOutreach = { ...board, players: board.players.map((p) => ({ ...p, stages: undefined })) };
    const html = frame(state({ player: who, tab: 'weeks', board: noOutreach }));
    assert.match(html, /class="tl-heat"/, who);
    assert.match(html, /WHAT YOU DID/, who);
    assert.match(html, /OUTREACH SO FAR/, who);
    for (const label of ['Outreach', 'Replies', 'Meetings', 'Qualified', 'Deals']) assert.ok(html.includes('<td>' + label + '</td><td class="num">0</td>'), label);
    assert.doesNotMatch(html, /NaN|undefined/);
  }
});

test('the frame has no footer or rules action on any tab', () => {
  for (const tab of ['weeks', 'history', 'work']) {
    assert.doesNotMatch(frame(state({ tab })), /<footer|tl-foot|data-act="rules"|ESC CLOSES/);
  }
});

test('the daily chart draws every closed day, the rank floors and a label per week, and reads out a day', () => {
  const p = board.players[0];
  const svg = dailyChartSvg(p, board);
  assert.equal((svg.match(/class="hit"/g) ?? []).length, p.days.length);
  assert.match(svg, /class="rating"/);
  assert.match(svg, />IRON</);
  assert.match(svg, />W1</);
  assert.match(dailyChartSvg({ ...p, days: [] }, board), /No days yet/);
  const open = p.days.find((d) => d.open);
  assert.doesNotMatch(dayReadout(p, board, open.day), /at the close/, 'the open day has no close line yet');
  const moving = p.days.find((d) => !d.placing && d.gain > 0);
  assert.match(dayReadout(p, board, moving.day).replace(/ /g, ' '), /^<b>[A-Z]{3} \d+<\/b> [+−±][\d.]+ from tasks · [+−±][\d.]+ at the close · net [+−±][\d.]+ · LP [\d.]+ \(\w+\)$/);
  assert.doesNotMatch(dayReadout(p, board, moving.day), /point|usual/i);
  // a line may break only at the separators: every label is glued to its figure
  assert.match(dayReadout(p, board, moving.day), /net [+−±][\d.]+ · LP [\d.]+ \(\w+\)$/);
  assert.doesNotMatch(dayReadout(p, board, moving.day).replace(/^<b>[^<]*<\/b> /, ''), /[^·] [^·]/);
});

test('the daily chart\'s line steps at each task and at the close; without a task list it joins the days', () => {
  const p = board.players[0];
  const line = (svg) => /class="rating" d="([^"]+)"/.exec(svg)[1].split(' ').filter((s) => /^[ML]/.test(s)).length;
  const withEvents = dailyChartSvg(p, board), without = dailyChartSvg({ ...p, events: [] }, board);
  assert.ok(line(withEvents) > line(without), 'steps add points to the line');
  assert.equal(line(without), p.days.length + p.days.filter((d) => d.raid > 0).length, 'a point per day close, and a raid win is a step');
  assert.match(withEvents, /class="decay"/);
  assert.match(withEvents, /class="lane"/);
});

test('the numbers show LP, today from tasks and the net, the week, PLACING; no slip, no usual, no points', () => {
  const html = frame(state({ tab: 'weeks' }));
  for (const label of ['LP', 'TODAY', 'FROM TASKS TODAY', 'THIS WEEK', 'STATUS', 'DAILY LP']) assert.match(html, new RegExp(`>${label}<`), label);
  assert.match(html, /<dd>STEADY<\/dd>/);
  assert.doesNotMatch(html, /SEASON SCORE|STREAK|PROVISIONAL|USUAL|LAST 7 DAYS|CALIBRATING|SLIP|>PTS?</);
  const fresh = { ...board, players: board.players.map((p) => ({ ...p, placing: true, days: p.days.map((d) => ({ ...d, placing: true })) })) };
  const placing = frame(state({ tab: 'weeks', board: fresh }));
  assert.match(placing, /<dd>PLACING<\/dd>/);
});

test('the match history tab lists each day newest first: tasks, the close line, net, then the tasks with their LP; no slip line', () => {
  const html = frame(state({ tab: 'history' }));
  assert.match(html, /aria-selected="true" aria-controls="tl-pane">MATCH HISTORY</);
  const hist = /class="tl-scroll tl-hist"[^>]*>(.*)<\/div><\/section>/s.exec(html)[1];
  const days = [...hist.matchAll(/<article class="tl-day[^"]*" data-day="([^"]+)"/g)].map((m) => m[1]);
  const cleo = board.players.find((p) => p.id === 'cleo');
  assert.deepEqual(days, cleo.days.map((d) => d.day).reverse());
  assert.match(hist, /<em>TODAY<\/em>/);
  const today = hist.split('<article').find((a) => a.includes('class="tl-day today"') || a.includes('tl-day today'));
  assert.match(today, /<span class="up">\+[\d.]+<\/span><span class="dim">AT CLOSE<\/span><span class="net [^"]*">[+−±][\d.]+<\/span><\/header>/);
  assert.match(today, /<li><span class="what"><span class="k">[A-Z ]+PR<\/span><span class="t"[^>]*>[^<]+<\/span><\/span><b class="up">\+[\d.]+<\/b><\/li>/);
  assert.match(frame(state({ tab: 'history', focusDay: today.match(/data-day="([^"]+)"/)[1] })), /tl-day today focus/);
  assert.doesNotMatch(hist, /point|PTS|slip/i);
  assert.match(html, /<span>CLOSE<\/span><span>NET<\/span>/);
  // an old board (no gain / close / events): the net alone
  const old = { ...board, players: board.players.map((p) => ({ ...p, events: undefined, days: p.days.map(({ gain, close, placing, ...d }) => d) })) };
  const oldHtml = frame(state({ tab: 'history', board: old }));
  assert.match(oldHtml, /<span class="dim">–<\/span><span class="dim">–<\/span><span class="net [^"]*">[+−±][\d.]+<\/span><\/header>/);
  assert.match(oldHtml, /No tasks\./);
});

test('UI icons: every sprite bakes small and crisp, and the markup is an svg box in whole sprite pixels', () => {
  for (const [name, bake] of Object.entries(UI_ICONS)) {
    const b = bake();
    assert.ok(b.w >= 5 && b.w <= 16 && b.h >= 7 && b.h <= 16, `${name} is ${b.w}x${b.h}`);
    assert.ok(b.col.some(Boolean), name);
    const html = uiIcon(name);
    assert.match(html, /^<span class="ui-ic /, name);
    assert.match(html, /<svg class="px[^"]*" viewBox="0 0 \d+ \d+"/, name);
  }
  assert.throws(() => uiIcon('nope'), /No such UI icon/);
  for (const name of ['work', 'home', 'visit', 'dress', 'back', 'guestbook', 'edit']) assert.ok(UI_ICONS[name], name);
});

const prospect = (stage, name, points) => ({ kind: 'outreach', stage, type: stage, points, prospect: name, player: 'cleo', at: '2026-11-17T10:00:00Z' });

test('the WORK tab shows when each PR was merged (Pacific date), the ones with the judge included', () => {
  const html = frame(state({ work: week([pr({ type: 'L', points: 8, at: '2026-11-17T18:00:00Z' }), pr({ number: 2, type: 'S', points: 1 })], [{ repo: 'a/b', number: 9, title: 'w', url: 'https://github.com/a/b/pull/9', merged_at: '2026-11-18T06:30:00Z' }]) }));
  assert.match(html, /<th class="mid">SIZE<\/th><th>WHEN<\/th><th class="num">LP<\/th>/);
  assert.match(html, /<td class="dim when">Tue, Nov 17<\/td>/);
  assert.match(html, /<td class="dim when">Tue, Nov 17<\/td><td class="num">–<\/td>/); // 06:30 UTC on the 18th is still the 17th in Pacific
  assert.match(html, /<td class="dim when"><\/td>/); // no date: an empty cell, not "Invalid Date"
  assert.match(frame(state({ work: week([]) })), /No pull requests this week\.|colspan="5"/);
});

test('the WORK tab of a week with only PRs ends the repo list with the week by size, and keeps both kind buttons', () => {
  const mine = frame(state({ work: week([pr({ type: 'L', points: 8 }), pr({ number: 2, type: 'S', points: 1, shipConfirmed: true })], [{ repo: 'a/b', number: 9, title: 'w', url: 'https://github.com/a/b/pull/9' }]) }));
  assert.match(mine, /THE WEEK BY SIZE/);
  assert.match(mine, /<li><i class="sL"[^>]*><\/i><span>L · Large<\/span><em>1<\/em><\/li>/);
  assert.match(mine, /1 SHIPPED/);
  assert.match(mine, /1 WITH THE JUDGE/);
  assert.doesNotMatch(mine, /class="tl-stage /);
});

test('the WORK tab of a week with only outreach starts with the week by stage, as filters, for any player', () => {
  const items = [prospect('reply', 'a.example', 1), prospect('deal', 'b.example', 20)];
  for (const who of ['ada', 'cleo', 'ben']) {
    const html = frame(state({ me: who, player: who, work: week(items) }));
    assert.equal([...html.matchAll(/class="tl-stage stage-/g)].length, 5, who);
    assert.match(html, /data-stage="deal" aria-pressed="false"[^>]*><span>DEALS<\/span><b>1<\/b><em>–<\/em>/);
    assert.doesNotMatch(html, /THE WEEK BY SIZE/);
  }
  const only = frame(state({ stage: { cleo: 'deal' }, work: week(items) }));
  assert.match(only, /data-stage="deal" aria-pressed="true"/);
  assert.ok(!only.includes('a.example'), 'the filter hides the other stages');
});

test('WORK keeps the correction visible without including the rejected award in the stage count or LP', () => {
  const win = { ...prospect('qualified', 'acme', 10), status: 'counted', lp: 10 };
  const duplicate = { ...win, status: 'rejected' };
  const reversal = { ...duplicate, kind: 'outreach-reversal', points: -10, lp: -10 };
  const html = frame(state({ work: week([win, duplicate, reversal]) }));
  assert.match(html, /<span>OUTREACH<\/span><em>1<\/em>/);
  assert.match(html, /<span>QUALIFIED<\/span><b>1<\/b><em>\+10\.0<\/em>/);
  assert.match(html, /qualified taken back/);
});

test('the WORK outreach list names a LinkedIn party by its title, never its provider id; a domain stays a domain', () => {
  const items = [{ ...prospect('reply', 'acoaaf27bsgbttjusxyscjqeisy2z_qtcc-8nb0', 1), title: 'Keaton Smith' }, { ...prospect('reply', 'a.example', 1), title: 'a.example' }, prospect('outreach', 'b.example', 1)];
  const html = frame(state({ kind: { cleo: 'outreach' }, work: week(items) }));
  assert.match(html, /<i aria-hidden="true">K<\/i><span><b>Keaton Smith<\/b>/);
  assert.ok(!html.includes('acoaaf27'), 'the provider id is not shown');
  assert.match(html, /<b>a\.example<\/b>/);
  assert.match(html, /<b>b\.example<\/b>/, 'an item without a title shows its prospect');
});

test('the WORK tab of a week with both kinds has a switch (PRs first) that shows one kind at a time', () => {
  const items = [pr({ number: 1 }), pr({ number: 2, type: 'S', points: 1 }), prospect('reply', 'a.example', 1)];
  const html = frame(state({ work: week(items) }));
  assert.match(html, /class="tl-kinds" role="group"[^>]*><button[^>]*data-kind="pr" aria-pressed="true"><span>PULL REQUESTS<\/span><em>2<\/em><\/button><button[^>]*data-kind="outreach" aria-pressed="false"><span>OUTREACH<\/span><em>1<\/em><\/button>/);
  assert.match(html, /THE WEEK BY SIZE/);
  assert.ok(!html.includes('a.example'), 'the outreach list is behind its button');
  const out = frame(state({ kind: { cleo: 'outreach' }, work: week(items) }));
  assert.match(out, /data-kind="outreach" aria-pressed="true"/);
  assert.match(out, /a\.example/);
  assert.doesNotMatch(out, /THE WEEK BY SIZE/);
  assert.match(out, /class="tl-stage stage-/);
});

test('a PR waiting with the judge alone still shows the PR view; an empty week says so', () => {
  const waiting = frame(state({ work: week([], [{ repo: 'a/b', number: 9, title: 'w', url: 'https://github.com/a/b/pull/9' }]) }));
  assert.match(waiting, /1 WITH THE JUDGE|a\/b/);
  assert.match(frame(state({ work: week([]) })), /No pull requests this week/);
});

test('no lane wording in the tools: the header names no lane', () => {
  for (const who of ['cleo', 'ben', 'ada']) assert.doesNotMatch(frame(state({ player: who, me: who, tab: 'weeks' })), /ENGINEERING|OUTREACH LANE|>OUTREACH</);
});

test('every player and week offers both counted kinds, even when a selected kind is empty', () => {
  for (const player of ['cleo', 'ben', 'ada']) {
    for (const weekId of [board.openWeek, board.players.find((p) => p.id === player).weeks[0].week]) {
      for (const items of [[], [pr()], [prospect('reply', 'a.example', 1)]]) {
        for (const selected of [undefined, 'pr', 'outreach']) {
          const html = frame(state({ player, week: { [player]: weekId }, kind: { [player]: selected }, work: week(items) }));
          for (const [id, label, count] of [['pr', 'PULL REQUESTS', items.filter((i) => i.kind === 'pr').length], ['outreach', 'OUTREACH', items.filter((i) => i.kind === 'outreach').length]]) {
            assert.match(html, new RegExp('data-kind="' + id + '" aria-pressed="(?:true|false)"><span>' + label + '</span><em>' + count + '</em>'));
          }
          if (selected === 'outreach' && !items.some((i) => i.kind === 'outreach')) assert.match(html, /No outreach this week\./);
          if (selected === 'pr' && !items.some((i) => i.kind === 'pr')) assert.match(html, /No pull requests this week\./);
        }
      }
    }
  }
});

test('the week summary sits outside the control bar and carries its full text in a title', () => {
  const html = frame(state({ work: week([pr()]) }));
  assert.match(html, /data-act="refresh"[^>]*aria-label="Refresh[^"]*"[^>]*>.*?<\/button><\/div>\s*<p class="tl-sum" title="[^"]+"><span>[^<]+<\/span><b>[^<]+<\/b><\/p>/);
});

test('repo labels are short but keep full names in titles; PR titles keep their full tooltip', () => {
  const html = frame(state({ work: week([pr({ repo: 'northwind/api', title: 'Rebuild sync engine' }), pr({ repo: 'other/bundle', number: 2 })]) }));
  assert.match(html, /<b title="northwind\/api">api<\/b>/);
  assert.match(html, /<b title="other\/bundle">other\/bundle<\/b>/);
  assert.match(html, /class="tl-link" title="Rebuild sync engine"/);
});

test('the heatmap LP row contains whole numbers, including the open week', () => {
  const html = frame(state({ tab: 'weeks' }));
  const values = [...html.matchAll(/class="hp(?: open)?">([^<]*)<\/span>/g)].map((m) => m[1]).filter(Boolean);
  assert.ok(values.length);
  assert.ok(values.every((value) => /^\d+$/.test(value)));
});
