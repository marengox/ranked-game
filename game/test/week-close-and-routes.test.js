import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from '../src/data/fixture.json' with { type: 'json' };
import { useCalendar, weekOfDay as engineWeek } from '../../server/src/engine/weeks.js';
import { computeInventory as serverInventory } from '../../server/src/game/shared/rewards.js';
import { computeInventory, launchWeekOf, weekOfDay } from '../src/game/rewards.js';
import { bossWinWeek } from '../src/game/raid.js';
import { derive } from '../src/data/derive.js';
import { frame } from '../src/hud/tools/views.js';
import { weekSummary } from '../src/hud/tools/model.js';
import { dailyChartSvg } from '../src/hud/tools/chart.js';
import { playerRoute } from '../src/home/route.js';

for (const [close, expected] of [['sunday', '2026-11-22'], [undefined, '2026-11-20']]) {
  test(`HUD, Work chart, and both reward engines agree on the ${close ?? 'legacy Friday'} close`, () => {
    const board = structuredClone(fixture.board);
    if (close) board.weekClose = { day: close, time: '17:00' };
    else delete board.weekClose;
    useCalendar({ weekClose: board.weekClose, timezone: 'Pacific/Auckland' });
    const day = '2026-11-19';
    const after = close ? '2026-11-23' : '2026-11-21';
    for (const d of [day, expected, after]) assert.equal(weekOfDay(d, board), engineWeek(d));
    assert.equal(weekOfDay(day, board), expected);
    board.openWeek = expected;
    board.players = [board.players[0]];
    board.seasons = [];
    const p = board.players[0];
    p.weeks = []; p.events = [];
    p.days = [day, expected, after].map((date, i) => ({ day: date, lp: 50, band: 1, gain: [5, 2, 30][i] }));
    board.season.days = [day, expected, after];
    const hud = derive(board);
    assert.equal(hud.players[0].weekGain, 7);
    assert.deepEqual(hud.chart.xlabels.map((label) => hud.chart.dates[label.i]), [expected]);
    const weeksPane = frame({ board, player: p.id, tab: 'weeks', readout: day, week: {}, stage: {}, art: { portrait: () => '', gem: () => '' } });
    assert.ok(weeksPane.includes(`data-act="open-week" data-week="${expected}"`));
    assert.match(weekSummary(p, board, expected).text, /\+7\.0 from tasks/);
    const svg = dailyChartSvg(p, board, { selected: day });
    assert.ok(svg.includes(`data-day="${day}" data-week="${expected}"`));
    assert.ok(svg.includes(`data-week="${expected}" class="on"`));
    assert.equal(launchWeekOf(board, { preview: true }), expected);
    for (const inventory of [computeInventory, serverInventory]) {
      assert.equal(inventory(board)[p.id].find((g) => g.reason === 'Promoted to Iron').week, expected);
    }
    assert.equal(bossWinWeek({ month: '2026-11-01' }, { ...board, lastClosed: '2026-12-04' }), close ? '2026-11-29' : '2026-11-27');
  });
}

test('Home and Work hashes accept roster IDs and preserve the requested Work tab', () => {
  const roster = [{ id: 'ada_l' }, { id: 'ada-l' }];
  for (const { id } of roster) {
    for (const kind of ['home', 'work']) assert.deepEqual(playerRoute(`#${kind}/${id}`, roster), { id, kind, tab: null });
    assert.deepEqual(playerRoute(`#work/${id}/weeks`, roster), { kind: 'work', id, tab: 'weeks' });
  }
  for (const hash of ['#home/unknown', '#work/ada.l', '#work/ada_l/weeks/more']) assert.equal(playerRoute(hash, roster), null);
});
