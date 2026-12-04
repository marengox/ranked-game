// The in-game tools: a read-only look at a player's season, wired to the server's own JSON API (src/hud/tools/api.js).
// A themed panel over the stage, opened by the Work button of a player's panel (#work/<player>) or of the home:
//   DAILY LP (id weeks)  the daily LP chart (the line steps at each task and at the close), the numbers; the outreach season totals and heatmap for a player who has outreach
//   MATCH HISTORY (id history)  every day: LP from tasks, the close line, the net, and each task with its LP
//   WORK   a week's items with the judge's reasoning (the week picker; a repo table for the PRs and a stage list for the outreach, each when the player has that kind of work that week)
// Nothing here writes. Scoring is automatic (the judge, the hourly sync) and players act in the game itself, so the panel
// only shows history: scored PRs and outreach, the LP each moved, the close line.
//
//   const tools = openTools({ board, me, demo, player, tab, api, reload, onClose, onPlayer })
//     board   the GET api/board payload          me      the player id behind the request (or null)
//     api     createApi() from ./api.js          reload  async () => fresh board; re-derives the HUD and the stage
//   tools.setPlayer(id) / tools.setTab(tab) / tools.update(board) / tools.close()
import './tools.css';
import './buttons.css';
import { frame, penaltyReadout } from './views.js';
import { createApi } from './api.js';
import { portraitHtml, gemSvg } from '../art.js';
import * as M from './model.js';

export function openTools({ board, me = null, demo = false, player, tab = 'history', api = createApi({ demo }), reload = async () => board, onClose, onPlayer, host = document.body } = {}) {
  const opener = document.activeElement;
  const st = {
    art: { portrait: portraitHtml, gem: gemSvg },
    board, me, demo, api, player: M.playerOf(board, player) ? player : board.players[0].id,
    tab: M.TABS.some(([id]) => id === tab) ? tab : 'history',
    week: {}, repo: {}, stage: {}, kind: {},
    work: { key: '', status: 'loading', data: null, error: '' },
    weekMenu: false, readout: null, focusDay: null,
  };
  const root = document.createElement('div');
  root.className = 'tl-root';
  root.innerHTML = '<div class="tl-scrim" data-act="close"></div><div class="tl-slot"></div>';
  host.append(root);
  const slot = root.querySelector('.tl-slot');
  let alive = true;
  const workRequests = new Map();

  // ---- drawing ----
  const key = () => `${st.player}|${st.week[st.player] ?? st.board.openWeek}`;
  const sigOf = (el) => (el ? [el.dataset?.act, el.dataset?.tab, el.dataset?.week, el.dataset?.repo, el.dataset?.id, el.dataset?.stage, el.dataset?.kind].join('|') : '');
  function render() {
    if (!alive) return;
    const scrolls = [...slot.querySelectorAll('.tl-scroll')].map((el) => el.scrollTop);
    const focus = sigOf(document.activeElement && slot.contains(document.activeElement) ? document.activeElement : null);
    slot.innerHTML = frame(st);
    slot.querySelectorAll('.tl-scroll').forEach((el, i) => { if (scrolls[i]) el.scrollTop = scrolls[i]; });
    if (focus) {
      const again = [...slot.querySelectorAll('button, a, [tabindex]')].find((el) => sigOf(el) === focus);
      again?.focus({ preventScroll: true });
    } else if (!slot.contains(document.activeElement)) slot.querySelector('[role=tab][aria-selected=true]')?.focus({ preventScroll: true });
  }

  // ---- reading ----
  async function loadWork({ quiet = false } = {}) {
    const wanted = key();
    if (!quiet || st.work.key !== wanted) st.work = { key: wanted, status: 'loading', data: null, error: '' };
    if (!quiet) render();
    try {
      let request = workRequests.get(wanted);
      if (!request) {
        request = api.week(st.player, st.week[st.player] ?? st.board.openWeek).finally(() => workRequests.delete(wanted));
        workRequests.set(wanted, request);
      }
      const data = await request;
      if (wanted === key()) st.work = { key: wanted, status: 'ready', data, error: '' };
    } catch (error) { if (wanted === key()) st.work = { key: wanted, status: 'error', data: null, error: error.message }; }
    render();
    return !alive || wanted !== key() || st.work.status === 'ready';
  }
  // A player's week must still exist after the board changed (a new season, a closed week).
  function checkWeeks() {
    for (const p of st.board.players) if (st.week[p.id] && !M.weekOptions(p, st.board).includes(st.week[p.id])) delete st.week[p.id];
  }
  // REFRESH: the hourly sync may have moved things, so the board, the week and the log are fetched again.
  async function refreshAll() {
    try { st.board = (await reload()) ?? st.board; } catch { /* the lists below still refresh */ }
    checkWeeks();
    await loadWork({ quiet: true });
  }

  const actions = {
    close: () => api2.close(),
    player: ({ id }) => api2.setPlayer(id),
    tab: ({ tab: t }) => api2.setTab(t),
    menu: () => { st.weekMenu = !st.weekMenu; render(); },
    week: ({ week }) => { st.week[st.player] = week; st.weekMenu = false; render(); loadWork(); },
    step: ({ dir }) => {
      const p = M.playerOf(st.board, st.player);
      st.week[st.player] = M.stepWeek(p, st.board, st.week[st.player] ?? st.board.openWeek, Number(dir));
      st.weekMenu = false; render(); loadWork();
    },
    refresh: () => refreshAll(),
    'retry-work': () => loadWork(),
    'open-day': ({ day }) => { st.focusDay = day; st.tab = 'history'; render(); slot.querySelector(`.tl-day[data-day="${day}"]`)?.scrollIntoView({ block: 'center' }); },
    'open-week': ({ week }) => { st.week[st.player] = week; st.tab = 'work'; render(); loadWork(); },
    heat: ({ week, stage }) => { st.week[st.player] = week; st.stage[st.player] = stage || null; if (stage) st.kind[st.player] = 'outreach'; st.tab = 'work'; render(); loadWork(); },
    kind: ({ kind }) => { st.kind[st.player] = kind; render(); },
    repo: ({ repo }) => { st.repo[st.player] = repo || null; render(); },
    'stage-all': () => { st.stage[st.player] = null; render(); },
    stage: ({ stage }) => { st.stage[st.player] = st.stage[st.player] === stage ? null : stage; render(); },
  };

  // ---- events ----
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-act]');
    if (st.weekMenu && !event.target.closest('.tl-menu') && button?.dataset.act !== 'menu') { st.weekMenu = false; render(); if (!button) return; }
    if (!button || button.disabled) return;
    const fn = actions[button.dataset.act];
    if (fn) { event.preventDefault(); fn({ ...button.dataset }); }
  });
  // the all-players menu in the header (views.js pickMenu)
  root.addEventListener('change', (event) => {
    const pick = event.target.closest?.('select[data-act=pick]');
    if (pick?.value) api2.setPlayer(pick.value);
  });
  // the chart: a day's numbers under it
  const showWeek = (target) => {
    const rect = target.closest?.('.hit');
    if (!rect) return;
    st.readout = rect.dataset.day;
    const p = M.playerOf(st.board, st.player);
    const read = slot.querySelector('.tl-read');
    if (read) read.innerHTML = penaltyReadout(p, st.board, st.readout);
    const open = slot.querySelector('[data-act=open-week]');
    if (open) open.dataset.week = rect.dataset.week;
    slot.querySelectorAll('.tl-chart text[data-week]').forEach((t) => t.classList.toggle('on', t.dataset.week === rect.dataset.week));
  };
  root.addEventListener('pointerover', (e) => showWeek(e.target));
  root.addEventListener('focusin', (e) => showWeek(e.target));
  root.addEventListener('click', (e) => showWeek(e.target));
  // Esc closes the menu, then the tools (before the stage's own Esc, which deselects a player).
  function onKey(event) {
    if (document.body.classList.contains('rb-on')) return; // the rule book is open over the tools: its own keys
    if (event.key === 'Escape') {
      event.stopImmediatePropagation(); event.preventDefault();
      if (st.weekMenu) { st.weekMenu = false; render(); } else api2.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const box = slot.querySelector('.tl') ?? slot;
    const items = [...box.querySelectorAll('button, a[href], [tabindex="0"]')].filter((el) => !el.disabled && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items.at(-1);
    if (!box.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  window.addEventListener('keydown', onKey, true);

  // ---- the handle ----
  const api2 = {
    root, get state() { return st; }, get player() { return st.player; },
    setPlayer(id) {
      if (!M.playerOf(st.board, id) || id === st.player) return;
      st.player = id; st.weekMenu = false; st.readout = null; st.focusDay = null;
      onPlayer?.(id);
      render();
      if (st.tab === 'work') loadWork();
    },
    setTab(t) {
      if (!M.TABS.some(([id]) => id === t)) return;
      st.tab = t; st.weekMenu = false; render();
      if (t === 'work' && st.work.key !== key()) loadWork();
    },
    update(next, { details = false } = {}) {
      st.board = next; checkWeeks(); render();
      // Refresh read-only work details without calling reload() again or resetting player/tab/week filters.
      return details ? loadWork({ quiet: true }).then((ok) => { if (!ok) throw new Error('Work details could not refresh.'); }) : Promise.resolve();
    },
    close() {
      if (!alive) return;
      alive = false;
      window.removeEventListener('keydown', onKey, true);
      root.remove();
      if (opener?.isConnected) opener.focus?.({ preventScroll: true });
      onClose?.();
    },
  };

  render();
  if (st.tab === 'work') loadWork({ quiet: true });
  return api2;
}
