// Authoritative Table Manager for shared village halls (Poker, Chess, Checkers, Liar's Dice).
// Keyed by place (e.g. 'hall/tavern', 'hall/guild', 'hall/library', 'hall/tavern-1') and tableId.
// Designed to accept an injected table catalog (e.g. PR 2's hallTables) while shipping clean
// default catalogs per hall kind. Tracks optional in-memory session/weekly win tallies only
// (ZERO LP, ZERO persistent currency, ZERO DB writes).
import {
  POKER_MAX_SEATS,
  POKER_MIN_SEATS,
  applyPokerAction,
  createPokerState,
  sitPoker,
  standPoker,
  tickPoker,
  viewPokerFor,
} from './poker.js';
import {
  CHESS_MAX_SEATS,
  CHESS_MIN_SEATS,
  applyChessAction,
  createChessState,
  sitChess,
  standChess,
  viewChessFor,
} from './chess.js';
import {
  CHECKERS_MAX_SEATS,
  CHECKERS_MIN_SEATS,
  applyCheckersAction,
  createCheckersState,
  sitCheckers,
  standCheckers,
  viewCheckersFor,
} from './checkers.js';
import {
  LIARS_DICE_MAX_SEATS,
  LIARS_DICE_MIN_SEATS,
  applyLiarsDiceAction,
  createLiarsDiceState,
  sitLiarsDice,
  standLiarsDice,
  tickLiarsDice,
  viewLiarsDiceFor,
} from './liars-dice.js';
import { chooseBotAction, nextBotIdentity } from './bots.js';

const PLACE_RE = /^hall\/[a-z0-9][a-z0-9_-]{0,47}$/;
const VALID_GAMES = new Set(['poker', 'chess', 'checkers', 'liars-dice']);

function fail(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function nowMs(nowFn) {
  const v = nowFn();
  return v instanceof Date ? v.getTime() : Number(v);
}

export function isValidHallPlace(place) {
  return typeof place === 'string' && PLACE_RE.test(place);
}

export function inferHallKind(place) {
  const venue = String(place).slice('hall/'.length).toLowerCase();
  if (venue.includes('guild')) return 'guild';
  if (venue.includes('library') || venue.includes('map') || venue.includes('parlour')) return 'library';
  return 'tavern';
}

export function defaultHallCatalog(place) {
  if (!isValidHallPlace(place)) return null;
  const kind = inferHallKind(place);
  if (kind === 'guild') {
    return [
      { id: 'guild-chess-1', game: 'chess', label: 'Grandmaster Chess Table', maxSeats: 2 },
      { id: 'guild-poker-1', game: 'poker', label: 'Parlour Hold\'em Table', maxSeats: 6 },
      { id: 'guild-dice-1', game: 'liars-dice', label: 'Captains\' Liar\'s Dice', maxSeats: 6 },
      { id: 'guild-checkers-1', game: 'checkers', label: 'Gallery Checkers Table', maxSeats: 2 },
    ];
  }
  if (kind === 'library') {
    return [
      { id: 'library-chess-1', game: 'chess', label: 'Scholar\'s Chess Table', maxSeats: 2 },
      { id: 'library-checkers-1', game: 'checkers', label: 'Reading Room Checkers', maxSeats: 2 },
      { id: 'library-poker-1', game: 'poker', label: 'Map Room Poker Table', maxSeats: 6 },
      { id: 'library-dice-1', game: 'liars-dice', label: 'Study Liar\'s Dice', maxSeats: 6 },
    ];
  }
  return [
    { id: 'tavern-poker-1', game: 'poker', label: 'Hearth Hold\'em Table', maxSeats: 6 },
    { id: 'tavern-dice-1', game: 'liars-dice', label: 'Barroom Liar\'s Dice', maxSeats: 6 },
    { id: 'tavern-chess-1', game: 'chess', label: 'Balcony Chess Table', maxSeats: 2 },
    { id: 'tavern-checkers-1', game: 'checkers', label: 'Balcony Checkers Table', maxSeats: 2 },
  ];
}

function gameAdapter(game) {
  if (game === 'poker') {
    return {
      minSeats: POKER_MIN_SEATS,
      defaultMaxSeats: POKER_MAX_SEATS,
      create: (opts) => createPokerState(opts),
      sit: sitPoker,
      stand: standPoker,
      act: applyPokerAction,
      tick: tickPoker,
      viewFor: viewPokerFor,
      canEvictBotOnHumanJoin: (s) => s.phase === 'waiting' || s.phase === 'showdown',
    };
  }
  if (game === 'chess') {
    return {
      minSeats: CHESS_MIN_SEATS,
      defaultMaxSeats: CHESS_MAX_SEATS,
      create: () => createChessState(),
      sit: sitChess,
      stand: standChess,
      act: applyChessAction,
      tick: () => ({ changed: false }),
      viewFor: viewChessFor,
      canEvictBotOnHumanJoin: (s) => s.phase === 'waiting' || s.phase === 'finished',
    };
  }
  if (game === 'checkers') {
    return {
      minSeats: CHECKERS_MIN_SEATS,
      defaultMaxSeats: CHECKERS_MAX_SEATS,
      create: () => createCheckersState(),
      sit: sitCheckers,
      stand: standCheckers,
      act: applyCheckersAction,
      tick: () => ({ changed: false }),
      viewFor: viewCheckersFor,
      canEvictBotOnHumanJoin: (s) => s.phase === 'waiting' || s.phase === 'finished',
    };
  }
  if (game === 'liars-dice') {
    return {
      minSeats: LIARS_DICE_MIN_SEATS,
      defaultMaxSeats: LIARS_DICE_MAX_SEATS,
      create: (opts) => createLiarsDiceState(opts),
      sit: sitLiarsDice,
      stand: standLiarsDice,
      act: applyLiarsDiceAction,
      tick: tickLiarsDice,
      viewFor: viewLiarsDiceFor,
      canEvictBotOnHumanJoin: (s) => s.phase === 'waiting' || s.phase === 'finished',
    };
  }
  throw new Error(`Unsupported table game: ${game}`);
}

export function createTableManager({
  now = () => Date.now(),
  rng = null,
  catalog = null,
  tickIntervalMs = 1_000,
} = {}) {
  let catalogProvider = catalog;
  // Map<place, Map<tableId, TableRecord>>
  const places = new Map();
  // Map<playerId, { place, tableId }>
  const playerSeats = new Map();
  // In-memory session/weekly win tallies (strictly non-LP, non-currency)
  const playerStats = new Map();

  function resolveCatalog(place) {
    if (!isValidHallPlace(place)) {
      throw fail(400, 'invalid_place', 'Place must be a valid hall (e.g. hall/tavern)');
    }
    let defs;
    if (typeof catalogProvider === 'function') {
      defs = catalogProvider(place);
    } else if (catalogProvider && typeof catalogProvider === 'object') {
      defs = catalogProvider[place] ?? catalogProvider[inferHallKind(place)] ?? null;
    } else {
      defs = defaultHallCatalog(place);
    }
    if (!Array.isArray(defs) || defs.length === 0) {
      throw fail(404, 'invalid_place', `Unknown hall: ${place}`);
    }
    return defs;
  }

  function ensurePlace(place) {
    const defs = resolveCatalog(place);
    let tableMap = places.get(place);
    if (!tableMap) {
      tableMap = new Map();
      places.set(place, tableMap);
    }
    const at = nowMs(now);
    for (const def of defs) {
      if (!def?.id || !VALID_GAMES.has(def.game)) continue;
      if (!tableMap.has(def.id)) {
        const adapter = gameAdapter(def.game);
        const maxSeats = def.maxSeats ?? adapter.defaultMaxSeats;
        tableMap.set(def.id, {
          id: def.id,
          place,
          game: def.game,
          label: def.label || def.id,
          meta: def.meta ? { ...def.meta } : null,
          minSeats: adapter.minSeats,
          maxSeats,
          adapter,
          state: adapter.create({ maxSeats }),
          version: 1,
          createdAt: at,
          updatedAt: at,
        });
      }
    }
    return tableMap;
  }

  function ensureStats(playerId) {
    let s = playerStats.get(playerId);
    if (!s) {
      s = {
        wins: 0,
        handsPlayed: 0,
        byGame: {
          poker: { wins: 0, played: 0 },
          chess: { wins: 0, played: 0 },
          checkers: { wins: 0, played: 0 },
          'liars-dice': { wins: 0, played: 0 },
        },
      };
      playerStats.set(playerId, s);
    }
    return s;
  }

  function recordOutcome(table) {
    const g = table.game;
    let participantIds = [];
    let winnerIds = [];

    if (g === 'poker' && table.state.phase === 'showdown' && table.state.showdown) {
      participantIds = table.state.showdown.participantIds ?? [];
      winnerIds = table.state.showdown.winnerIds ?? [];
    } else if ((g === 'chess' || g === 'checkers' || g === 'liars-dice') && table.state.phase === 'finished' && table.state.result) {
      participantIds = table.state.result.participantIds ?? [];
      if (table.state.result.winnerId) winnerIds = [table.state.result.winnerId];
    } else {
      return;
    }

    const winnerSet = new Set(winnerIds);
    for (const pid of new Set(participantIds)) {
      if (!pid || String(pid).startsWith('bot:')) continue;
      const st = ensureStats(pid);
      st.handsPlayed += 1;
      st.byGame[g].played += 1;
      if (winnerSet.has(pid)) {
        st.wins += 1;
        st.byGame[g].wins += 1;
      }
    }
  }

  function touch(table, at) {
    table.version += 1;
    table.updatedAt = at;
  }

  function clearBotsIfNoHumans(table, at) {
    const seats = table.state.seats;
    const humans = seats.filter((s) => s && !s.isBot);
    const bots = seats.filter((s) => s && s.isBot);
    if (humans.length === 0 && bots.length > 0) {
      for (const b of bots) {
        table.adapter.stand(table.state, b.id, { now: at, rng });
      }
      touch(table, at);
    }
  }

  function advanceBotTurns(table, at) {
    const botRng = rng ?? Math.random;
    // Safety cap prevents any runaway loop
    for (let step = 0; step < 32; step++) {
      // Auto-rebuy busted bots in poker when between hands
      if (table.game === 'poker' && (table.state.phase === 'waiting' || table.state.phase === 'showdown')) {
        let rebought = false;
        for (const s of table.state.seats) {
          if (s && s.isBot && s.chips === 0) {
            table.adapter.act(table.state, s.id, 'rebuy', {}, { now: at, rng });
            touch(table, at);
            rebought = true;
          }
        }
        if (rebought) continue;
      }

      // Check if a bot needs to respond to a chess draw offer even off-turn
      if (table.game === 'chess' && table.state.phase === 'playing' && table.state.drawOffer) {
        const oppSeatIdx = table.state.drawOffer === 'w' ? 1 : 0;
        const oppSeat = table.state.seats[oppSeatIdx];
        if (oppSeat?.isBot) {
          const decision = chooseBotAction('chess', table.state, oppSeatIdx, botRng);
          if (decision) {
            const res = table.adapter.act(table.state, oppSeat.id, decision.action, decision.payload, { now: at, rng });
            touch(table, at);
            if (res?.gameCompleted) recordOutcome(table);
            continue;
          }
        }
      }

      let turnSeat = null;
      if (table.game === 'poker' || table.game === 'liars-dice') {
        turnSeat = table.state.turnSeat;
      } else if (table.game === 'chess' && table.state.phase === 'playing') {
        turnSeat = table.state.turn === 'w' ? 0 : 1;
      } else if (table.game === 'checkers' && table.state.phase === 'playing') {
        turnSeat = table.state.turn === 'd' ? 0 : 1;
      }

      if (turnSeat === null) break;
      const activeSeat = table.state.seats[turnSeat];
      if (!activeSeat || !activeSeat.isBot) break;

      const decision = chooseBotAction(table.game, table.state, turnSeat, botRng);
      if (!decision) break;
      const res = table.adapter.act(table.state, activeSeat.id, decision.action, decision.payload, { now: at, rng });
      touch(table, at);
      if (res?.handCompleted || res?.gameCompleted || res?.matchCompleted) {
        recordOutcome(table);
      }
    }
  }

  function tickTable(table, at) {
    const res = table.adapter.tick(table.state, { now: at, rng });
    if (res?.changed) {
      touch(table, at);
      if (res.handCompleted || res.matchCompleted) {
        recordOutcome(table);
      }
      advanceBotTurns(table, at);
    }
  }

  function tick(customNow = null) {
    const at = customNow !== null ? customNow : nowMs(now);
    for (const tableMap of places.values()) {
      for (const table of tableMap.values()) {
        tickTable(table, at);
      }
    }
  }

  function standFromCurrent(playerId, filterPlace = null) {
    const loc = playerSeats.get(playerId);
    if (!loc) return false;
    if (filterPlace && loc.place !== filterPlace) return false;
    const tableMap = places.get(loc.place);
    const table = tableMap?.get(loc.tableId);
    playerSeats.delete(playerId);
    if (!table) return false;
    const at = nowMs(now);
    const wasPlaying = table.state.phase !== 'waiting' && table.state.phase !== 'finished' && table.state.phase !== 'showdown';
    const removed = table.adapter.stand(table.state, playerId, { now: at, rng });
    if (removed) {
      touch(table, at);
      if (wasPlaying && (table.state.phase === 'showdown' || table.state.phase === 'finished')) {
        recordOutcome(table);
      }
      clearBotsIfNoHumans(table, at);
      advanceBotTurns(table, at);
    }
    return removed;
  }

  function viewTable(table, viewerId, at) {
    const gameView = table.adapter.viewFor(table.state, viewerId, at);
    const mySeatIdx = table.state.seats.findIndex((s) => s && s.id === viewerId);
    const occupied = table.state.seats.filter(Boolean).length;
    const bots = table.state.seats.filter((s) => s && s.isBot);
    const humans = table.state.seats.filter((s) => s && !s.isBot);
    const hasEmpty = occupied < table.maxSeats;
    const canEvictBot = !hasEmpty && bots.length > 0 && table.adapter.canEvictBotOnHumanJoin(table.state);
    const canAddBot = humans.length >= 1 && hasEmpty && (table.maxSeats > 2 || bots.length === 0);

    return {
      id: table.id,
      place: table.place,
      game: table.game,
      label: table.label,
      ...(table.meta ? { meta: table.meta } : {}),
      minSeats: table.minSeats,
      maxSeats: table.maxSeats,
      occupiedSeats: occupied,
      version: table.version,
      updatedAt: table.updatedAt,
      seated: mySeatIdx !== -1,
      mySeat: mySeatIdx === -1 ? null : mySeatIdx,
      spectating: mySeatIdx === -1,
      canSit: mySeatIdx === -1 && (hasEmpty || canEvictBot),
      hasBot: bots.length > 0,
      botCount: bots.length,
      canAddBot,
      state: gameView,
    };
  }

  function listTables(place, viewerId) {
    const tableMap = ensurePlace(place);
    const at = nowMs(now);
    const tables = [];
    for (const table of tableMap.values()) {
      tickTable(table, at);
      tables.push(viewTable(table, viewerId, at));
    }
    return {
      ok: true,
      place,
      now: at,
      tables,
      stats: getStats(viewerId),
    };
  }

  function getTable(place, tableId) {
    const tableMap = ensurePlace(place);
    const table = tableMap.get(tableId);
    if (!table) throw fail(404, 'table_not_found', `No table '${tableId}' in ${place}`);
    return table;
  }

  function act({ place, tableId, playerId, playerName = null, action, payload = {} }) {
    if (!playerId || typeof playerId !== 'string') {
      throw fail(400, 'invalid_player', 'Valid player identity required');
    }
    if (!tableId || typeof tableId !== 'string') {
      throw fail(400, 'invalid_table', 'tableId is required');
    }
    if (!action || typeof action !== 'string') {
      throw fail(400, 'invalid_action', 'action is required');
    }

    const table = getTable(place, tableId);
    const at = nowMs(now);
    tickTable(table, at);

    if (action === 'sit') {
      // If seated at a DIFFERENT table, cleanly leave it first
      const prev = playerSeats.get(playerId);
      if (prev && (prev.place !== place || prev.tableId !== tableId)) {
        standFromCurrent(playerId);
      }

      // If table is full of bots and idle/between hands, evict one bot to welcome the human
      const hasEmpty = table.state.seats.some((s) => s === null);
      if (!hasEmpty && table.adapter.canEvictBotOnHumanJoin(table.state)) {
        const botSeat = [...table.state.seats].reverse().find((s) => s && s.isBot);
        if (botSeat) {
          table.adapter.stand(table.state, botSeat.id, { now: at, rng });
        }
      }

      table.adapter.sit(
        table.state,
        { playerId, name: playerName || playerId, seat: payload?.seat ?? null, isBot: false },
        { now: at, rng },
      );
      playerSeats.set(playerId, { place, tableId });
      touch(table, at);
      advanceBotTurns(table, at);
      return { ok: true, place, now: at, table: viewTable(table, playerId, at) };
    }

    if (action === 'stand' || action === 'leave') {
      const idx = table.state.seats.findIndex((s) => s && s.id === playerId);
      if (idx === -1) throw fail(409, 'not_seated', 'You are not seated at this table');
      standFromCurrent(playerId);
      return { ok: true, place, now: at, table: viewTable(table, playerId, at) };
    }

    if (action === 'add_bot') {
      const seatedHumans = table.state.seats.filter((s) => s && !s.isBot);
      if (seatedHumans.length === 0) {
        throw fail(409, 'not_seated', 'Sit at the table before adding a House Bot');
      }
      if (!seatedHumans.some((s) => s.id === playerId)) {
        throw fail(409, 'not_seated', 'Only a seated player can add a House Bot');
      }
      const existingBots = table.state.seats.filter((s) => s && s.isBot);
      if (table.maxSeats === 2 && existingBots.length >= 1) {
        throw fail(409, 'bot_limit', 'Only one House Bot can join a 2-player table');
      }
      const bot = nextBotIdentity(table.state.seats);
      table.adapter.sit(
        table.state,
        { playerId: bot.id, name: bot.name, seat: payload?.seat ?? null, isBot: true },
        { now: at, rng },
      );
      touch(table, at);
      advanceBotTurns(table, at);
      return { ok: true, place, now: at, table: viewTable(table, playerId, at) };
    }

    if (action === 'remove_bot') {
      const seatedHumans = table.state.seats.filter((s) => s && !s.isBot);
      if (!seatedHumans.some((s) => s.id === playerId)) {
        throw fail(409, 'not_seated', 'Only a seated player can remove a House Bot');
      }
      let targetBot = null;
      if (payload?.botId) {
        targetBot = table.state.seats.find((s) => s && s.isBot && s.id === payload.botId);
      } else if (Number.isInteger(payload?.seat)) {
        const s = table.state.seats[payload.seat];
        if (s?.isBot) targetBot = s;
      } else {
        targetBot = [...table.state.seats].reverse().find((s) => s && s.isBot);
      }
      if (!targetBot) {
        throw fail(409, 'no_bot', 'No House Bot is seated at this table');
      }
      table.adapter.stand(table.state, targetBot.id, { now: at, rng });
      touch(table, at);
      advanceBotTurns(table, at);
      return { ok: true, place, now: at, table: viewTable(table, playerId, at) };
    }

    // Game-specific action
    const res = table.adapter.act(table.state, playerId, action, payload, { now: at, rng });
    touch(table, at);
    if (res?.handCompleted || res?.gameCompleted || res?.matchCompleted) {
      recordOutcome(table);
    }
    advanceBotTurns(table, at);
    return { ok: true, place, now: at, table: viewTable(table, playerId, at) };
  }

  function onPlayerLeave(playerId, place = null) {
    return standFromCurrent(playerId, place);
  }

  function getStats(playerId) {
    if (!playerId) return { wins: 0, handsPlayed: 0, byGame: {} };
    const st = playerStats.get(playerId);
    if (!st) {
      return {
        wins: 0,
        handsPlayed: 0,
        byGame: {
          poker: { wins: 0, played: 0 },
          chess: { wins: 0, played: 0 },
          checkers: { wins: 0, played: 0 },
          'liars-dice': { wins: 0, played: 0 },
        },
      };
    }
    return structuredClone(st);
  }

  function setCatalog(nextCatalog) {
    catalogProvider = nextCatalog;
  }

  let timer = null;
  if (tickIntervalMs > 0) {
    timer = setInterval(() => tick(), tickIntervalMs);
    timer.unref?.();
  }

  function close() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return {
    listTables,
    getTable,
    act,
    tick,
    onPlayerLeave,
    getStats,
    setCatalog,
    close,
  };
}
