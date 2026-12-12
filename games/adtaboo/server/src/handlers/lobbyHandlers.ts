import type { SocketContext } from '@games/server-core';
import { logger } from '@games/server-core';
import type { TeamId } from '@games/adtaboo-shared';
import { GamePhase } from '@games/adtaboo-shared';
import { AdtabooRoom } from '../AdtabooRoom.js';
import { buildGameState } from '../buildGameState.js';
import { emitSetupCards, broadcastTabooMasters } from './setupHandlers.js';

function isTeamOrNone(value: unknown): value is TeamId | null {
  return value === 'A' || value === 'B' || value === null;
}

/** Settings arrive as whole numbers; anything else is ignored. */
function isWholeNumber(value: unknown): value is number {
  return Number.isInteger(value);
}

/** Taboo-specific lobby handlers (game:start, taboo-master:set, settings:update, team:join) */
export function registerAdtabooLobbyHandlers(ctx: SocketContext<AdtabooRoom>) {
  const { io, socket, rooms, metrics } = ctx;

  // Any player joins/switches/leaves a team
  socket.on('team:join', (payload: { team: TeamId | null }) => {
    if (!isTeamOrNone(payload?.team)) return;
    const { team } = payload;
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room) return;
    const player = room.getPlayer(playerId);
    if (!player) return;

    const oldTeam = player.team;
    if (oldTeam === team) return;

    // During active games, only allow unassigned mid-game joiners to pick a team
    if (room.isGameActive() && oldTeam) return;

    player.team = team;
    room.touch();

    // Clear TM if player was TM of their old team
    if (oldTeam && room.tabooMasters[oldTeam] === playerId) {
      room.tabooMasters[oldTeam] = null;
      io.to(room.code).emit('taboo-master:updated', { tabooMasters: room.tabooMasters });
    }

    io.to(room.code).emit('team:updated', { players: room.playerDTOs() });
    logger.info('room', 'Player changed team', { room: room.code, player: player.name, from: oldTeam, to: team });

    // Mid-game joiner picked a team — send them full game state
    if (room.isGameActive() && team) {
      socket.emit('room:mid-game-ready', {
        game: buildGameState(room, playerId),
        room: room.toDTO(),
      });
    }
  });

  // Host assigns/unassigns a player to a team
  socket.on('team:assign', (payload: { team: TeamId | null; targetPlayerId: string }) => {
    if (!isTeamOrNone(payload?.team) || typeof payload.targetPlayerId !== 'string') return;
    const { team, targetPlayerId } = payload;
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room || room.hostId !== playerId) return;

    const target = room.getPlayer(targetPlayerId);
    if (!target) return;

    const oldTeam = target.team;
    if (oldTeam === team) return;
    // Same rule as team:join: mid game, only players without a team can be placed
    if (room.isGameActive() && oldTeam) return;
    target.team = team;
    room.touch();

    // Clear TM if player was TM of their old team
    if (oldTeam && room.tabooMasters[oldTeam] === targetPlayerId) {
      room.tabooMasters[oldTeam] = null;
      io.to(room.code).emit('taboo-master:updated', { tabooMasters: room.tabooMasters });
    }

    io.to(room.code).emit('team:updated', { players: room.playerDTOs() });
    logger.info('room', 'Host assigned player to team', { room: room.code, player: target.name, team });

    // Mid-game joiner picked a team — send them full game state
    if (room.isGameActive() && team) {
      io.sockets.sockets.get(target.socketId)?.emit('room:mid-game-ready', {
        game: buildGameState(room, targetPlayerId),
        room: room.toDTO(),
      });
    }
  });

  socket.on('team-names:update', (payload: { teamNames: { A?: string; B?: string } }) => {
    const teamNames = payload?.teamNames;
    if (!teamNames || typeof teamNames !== 'object') return;
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room || room.hostId !== playerId || room.isGameActive()) return;
    if (typeof teamNames.A === 'string') room.teamNames.A = teamNames.A.trim().slice(0, 20) || 'Team A';
    if (typeof teamNames.B === 'string') room.teamNames.B = teamNames.B.trim().slice(0, 20) || 'Team B';
    io.to(room.code).emit('team-names:updated', { teamNames: room.teamNames });
    logger.debug('room', 'Team names updated', { room: room.code, teamNames: room.teamNames });
  });

  socket.on('taboo-master:set', (payload: { team: TeamId; masterId: string }) => {
    if ((payload?.team !== 'A' && payload?.team !== 'B') || typeof payload.masterId !== 'string') return;
    const { team, masterId } = payload;
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room) return;
    const isHost = room.hostId === playerId;
    // The current TM may pass their own role to another teammate (but not change the
    // opposing team's TM). Host retains full control over both slots.
    const isCurrentTm = room.tabooMasters[team] === playerId;
    if (!isHost && !isCurrentTm) return;
    if (!room.setTabooMaster(team, masterId)) return;
    broadcastTabooMasters({ room, emitter: io });
    logger.info('room', 'Taboo master set', {
      room: room.code,
      team,
      master: room.getPlayer(masterId)?.name,
      by: isHost ? 'host' : 'previous-tm',
    });
  });

  socket.on(
    'settings:update',
    (payload: { rounds?: number | null; timerSeconds?: number; wordsPerTurn?: number; maxTabooWords?: number }) => {
      if (!payload || typeof payload !== 'object') return;
      const { rounds, timerSeconds, wordsPerTurn, maxTabooWords } = payload;
      const playerId = ctx.getPlayerId();
      if (!playerId) return;
      const room = rooms.getRoomForPlayer(playerId);
      if (!room || room.hostId !== playerId || room.isGameActive()) return;
      if (rounds === null) room.settings.rounds = null;
      if (isWholeNumber(rounds)) room.settings.rounds = Math.max(1, Math.min(5, rounds));
      if (isWholeNumber(timerSeconds)) room.settings.timerSeconds = Math.max(10, Math.min(600, timerSeconds));
      if (isWholeNumber(wordsPerTurn)) room.settings.wordsPerTurn = Math.max(1, Math.min(10, wordsPerTurn));
      if (isWholeNumber(maxTabooWords)) room.settings.maxTabooWords = Math.max(5, Math.min(30, maxTabooWords));
      io.to(room.code).emit('settings:updated', { settings: room.settings });
      logger.debug('room', 'Settings updated', { room: room.code, settings: room.settings });
    },
  );

  socket.on('game:start', async () => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room || room.hostId !== playerId) return;
    const check = room.canStart();
    if (!check.ok) {
      socket.emit('room:error', { message: check.reason });
      return;
    }

    room.startGame();
    metrics.gameStarted();
    logger.info('game', 'Game started', {
      room: room.code,
      players: room.playerDTOs().map((p) => p.name),
      settings: room.settings,
    });

    io.to(room.code).emit('setup:started', {
      phase: GamePhase.PARALLEL_SETUP,
      round: room.game!.round,
      scores: room.game!.scores,
      challengeCards: [],
      tabooMasters: room.tabooMasters,
    });

    // Emit pre-picked clue-givers
    for (const team of ['A', 'B'] as const) {
      const cgId = room.game!.challenges[team].clueGiverId;
      if (cgId) io.to(room.code).emit('setup:clue-giver-set', { team, clueGiverId: cgId });
    }

    try {
      await room.fetchInitialWords();
    } catch (e) {
      logger.error('game', 'Failed to fetch initial words', { room: room.code, error: String(e) });
    }
    if (!room.game) return;

    emitSetupCards(room, io);
    io.to(room.code).emit('setup:status', room.getSetupStatus());
  });
}
