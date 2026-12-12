import type { SocketContext } from '@games/server-core';
import { logger } from '@games/server-core';
import type { CaveRoom } from '../CaveRoom.js';
import type { TeamId } from '@games/odes-for-cave-men-shared';

export function registerCaveLobbyHandlers(
  ctx: SocketContext<CaveRoom>,
  buildGameState?: (room: CaveRoom, playerId: string) => object | null,
) {
  const { io, socket, rooms } = ctx;

  // Any player joins/switches/leaves a team
  socket.on('team:join', ({ team }: { team: TeamId | null }) => {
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

    logger.info('room', 'Player changed team', { room: room.code, player: player.name, from: oldTeam, to: team });
    io.to(room.code).emit('team:updated', { players: room.playerDTOs() });

    // Mid-game joiner picked a team — send them full game state
    if (room.isGameActive() && team) {
      socket.emit('room:mid-game-ready', {
        game: buildGameState?.(room, playerId) ?? null,
        room: room.toDTO(),
      });
    }
  });

  // Host assigns/unassigns a player to a team
  socket.on('team:assign', ({ team, targetPlayerId }: { team: TeamId | null; targetPlayerId: string }) => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room || room.hostId !== playerId) return;
    if (room.isGameActive()) return;

    const target = room.getPlayer(targetPlayerId);
    if (!target) return;

    if (target.team === team) return;
    target.team = team;
    room.touch();

    logger.info('room', 'Host assigned player to team', { room: room.code, player: target.name, team });
    io.to(room.code).emit('team:updated', { players: room.playerDTOs() });
  });

  // Host updates team names
  socket.on('team-names:update', ({ teamNames }: { teamNames: { A?: string; B?: string } }) => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room || room.hostId !== playerId || room.isGameActive()) return;
    if (typeof teamNames?.A === 'string') room.teamNames.A = teamNames.A.trim().slice(0, 20) || 'Team A';
    if (typeof teamNames?.B === 'string') room.teamNames.B = teamNames.B.trim().slice(0, 20) || 'Team B';
    io.to(room.code).emit('team-names:updated', { teamNames: room.teamNames });
    logger.debug('room', 'Team names updated', { room: room.code, teamNames: room.teamNames });
  });

  // Settings update
  socket.on('settings:update', (settings: { rounds?: number | null; timerSeconds?: number }) => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room || playerId !== room.hostId) return;
    if (room.isGameActive()) return;

    const { rounds, timerSeconds } = settings;
    if (rounds === null) room.settings.rounds = null;
    if (typeof rounds === 'number' && Number.isFinite(rounds)) {
      room.settings.rounds = Math.max(1, Math.min(10, rounds));
    }
    if (typeof timerSeconds === 'number' && Number.isFinite(timerSeconds)) {
      room.settings.timerSeconds = Math.max(30, Math.min(180, timerSeconds));
    }
    room.touch();
    io.to(room.code).emit('settings:updated', { settings: room.settings });
  });

  // Game start
  socket.on('game:start', () => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room || playerId !== room.hostId) return;
    if (room.game) return;

    const check = room.canStart();
    if (!check.ok) {
      socket.emit('room:error', { message: check.reason });
      return;
    }

    room.startGame();
    ctx.metrics.gameStarted();
    logger.info('game', 'Game started', { room: room.code, round: 1, cluer: room.game!.cluerId });

    const nextCluer = room.game!.cluerId ? room.getPlayer(room.game!.cluerId) : null;
    io.to(room.code).emit('turn:ready', {
      phase: room.game!.phase,
      cluerId: room.game!.cluerId,
      cluerName: nextCluer?.name ?? null,
      playingTeam: room.game!.playingTeam,
      scores: room.game!.scores,
      round: room.game!.round,
    });
  });

  // Game reset (back to lobby)
  socket.on('game:reset', () => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room || playerId !== room.hostId) return;

    room.resetToLobby();
    logger.info('game', 'Game reset to lobby', { room: room.code });
    io.to(room.code).emit('game:reset', { room: room.toDTO() });
  });
}
