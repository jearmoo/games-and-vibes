import type { Server, Socket } from 'socket.io';
import type { SocketContext } from '@games/server-core';
import { logger } from '@games/server-core';
import type { TeamId } from '@games/adtaboo-shared';
import { GamePhase } from '@games/adtaboo-shared';
import { AdtabooRoom } from '../AdtabooRoom.js';
import { maskCards } from '../buildGameState.js';

export function registerSetupHandlers(ctx: SocketContext<AdtabooRoom>) {
  const { io, socket, rooms } = ctx;

  function getChallengeTarget(): TeamId | null {
    const playerId = ctx.getPlayerId();
    if (!playerId) return null;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room?.game) return null;
    const player = room.getPlayer(playerId);
    if (!player?.team) return null;
    return room.getOpposingTeam(player.team);
  }

  function emitSetupStatus() {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room?.game) return;
    io.to(room.code).emit('setup:status', room.getSetupStatus());
  }

  socket.on('setup:pick-clue-giver', (payload: { clueGiverId: string }) => {
    if (typeof payload?.clueGiverId !== 'string') return;
    const { clueGiverId } = payload;
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room?.game || room.game.phase !== GamePhase.PARALLEL_SETUP) return;
    const player = room.getPlayer(playerId);
    if (!player?.team) return;
    if (playerId !== room.tabooMasters[player.team]) return;

    if (room.setClueGiver(player.team, clueGiverId)) {
      const cgName = room.getPlayer(clueGiverId)?.name;
      logger.info('setup', 'Clue-giver picked', { room: room.code, team: player.team, clueGiver: cgName });
      for (const p of room.getTeamPlayers(player.team)) {
        io.to(p.socketId).emit('setup:clue-giver-set', { team: player.team, clueGiverId });
      }
      emitSetupStatus();
    }
  });

  socket.on('setup:suggest', (payload: { word: string }) => {
    if (typeof payload?.word !== 'string') return;
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room?.game || room.game.phase !== GamePhase.PARALLEL_SETUP) return;
    const forTeam = getChallengeTarget();
    if (!forTeam || room.game.challenges[forTeam].ready) return;

    const suggestions = room.suggestTabooWord(forTeam, payload.word);
    const player = room.getPlayer(playerId);
    if (!player?.team) return;
    for (const p of room.getTeamPlayers(player.team)) {
      io.to(p.socketId).emit('setup:taboo-updated', { forTeam, words: suggestions });
    }
    emitSetupStatus();
  });

  socket.on('setup:remove', (payload: { word: string }) => {
    if (typeof payload?.word !== 'string') return;
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room?.game || room.game.phase !== GamePhase.PARALLEL_SETUP) return;
    const forTeam = getChallengeTarget();
    if (!forTeam || room.game.challenges[forTeam].ready) return;
    const player = room.getPlayer(playerId);
    if (!player?.team || playerId !== room.tabooMasters[player.team]) return;

    const suggestions = room.removeTabooWord(forTeam, payload.word);
    for (const p of room.getTeamPlayers(player.team)) {
      io.to(p.socketId).emit('setup:taboo-updated', { forTeam, words: suggestions });
    }
    emitSetupStatus();
  });

  socket.on('setup:refresh-word', async (payload: { cardIndex: number }) => {
    if (!Number.isInteger(payload?.cardIndex)) return;
    const { cardIndex } = payload;
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room?.game || room.game.phase !== GamePhase.PARALLEL_SETUP) return;
    const forTeam = getChallengeTarget();
    if (!forTeam || room.game.challenges[forTeam].ready) return;
    const player = room.getPlayer(playerId);
    if (!player?.team || playerId !== room.tabooMasters[player.team]) return;

    const newWord = await room.refreshWord(forTeam, cardIndex);
    if (!newWord || !room.game) return;

    logger.info('setup', 'Word refreshed', { room: room.code, forTeam, index: cardIndex, newWord });
    for (const p of room.getTeamPlayers(player.team)) {
      io.to(p.socketId).emit('setup:cards-updated', {
        forTeam,
        cards: room.game.challenges[forTeam].cards.map((c) => ({ word: c.word, result: c.result })),
      });
    }
  });

  socket.on('setup:confirm', () => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room?.game || room.game.phase !== GamePhase.PARALLEL_SETUP) return;
    const forTeam = getChallengeTarget();
    if (!forTeam) return;
    const player = room.getPlayer(playerId);
    if (!player?.team || playerId !== room.tabooMasters[player.team]) return;

    const clueGiverId = room.game.challenges[player.team].clueGiverId;
    if (!clueGiverId) {
      socket.emit('room:error', { message: "Pick your team's clue-giver first" });
      return;
    }
    const clueGiver = room.getPlayer(clueGiverId);
    if (!clueGiver?.connected) {
      socket.emit('room:error', { message: 'Your clue-giver has disconnected — pick a new one' });
      return;
    }

    if (!room.confirmChallenge(forTeam)) {
      socket.emit('room:error', { message: `Need exactly ${room.settings.maxTabooWords} taboo words` });
      return;
    }

    logger.info('setup', 'Challenge locked in', { room: room.code, by: player.team, forTeam });
    emitSetupStatus();

    if (room.bothChallengesReady()) {
      logger.info('game', 'Both teams ready, preparing CLUING_A', { room: room.code });
      prepareCluingPhase(room, 'A', io);
    }
  });

  socket.on('setup:unconfirm', () => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room?.game || room.game.phase !== GamePhase.PARALLEL_SETUP) return;
    const forTeam = getChallengeTarget();
    if (!forTeam) return;
    const player = room.getPlayer(playerId);
    if (!player?.team || playerId !== room.tabooMasters[player.team]) return;

    if (room.unconfirmChallenge(forTeam)) {
      logger.info('setup', 'Challenge unlocked', { room: room.code, by: player.team, forTeam });
      emitSetupStatus();
    }
  });
}

export function prepareCluingPhase(room: AdtabooRoom, team: TeamId, io: Server) {
  if (!room.game) return;
  const opposingTeam = room.getOpposingTeam(team);
  const challenge = room.game.challenges[team];

  room.prepareCluingPhase(team);

  const basePayload = {
    clueGiverId: challenge.clueGiverId,
    timerEnd: null,
    phase: room.game.phase,
    team,
  };
  const cards = challenge.cards.map((c) => ({ word: c.word, result: c.result }));

  // Only the cluer on the cluing team sees the words, and nobody there sees the taboo words
  for (const p of room.getTeamPlayers(team)) {
    io.to(p.socketId).emit('clue:start', {
      ...basePayload,
      cards: p.id === challenge.clueGiverId ? cards : maskCards(cards),
      tabooWords: [],
      tabooBuzzes: {},
    });
  }

  // Opposing team sees cards + taboo words (for buzzing)
  for (const p of room.getTeamPlayers(opposingTeam)) {
    io.to(p.socketId).emit('clue:start', {
      ...basePayload,
      cards,
      tabooWords: challenge.tabooWords,
      tabooBuzzes: challenge.tabooBuzzes,
    });
  }
}

export function emitSetupCards(room: AdtabooRoom, io: Server) {
  if (!room.game) return;
  for (const team of ['A', 'B'] as TeamId[]) {
    const opposing = room.getOpposingTeam(team);
    for (const p of room.getTeamPlayers(team)) {
      io.to(p.socketId).emit('setup:cards-updated', {
        forTeam: opposing,
        cards: room.game.challenges[opposing].cards.map((c) => ({ word: c.word, result: c.result })),
      });
    }
  }
}

/** `io` reaches the whole room; a leaving player's socket reaches everyone but that player. */
type RoomEmitter = Pick<Server, 'to'> | Pick<Socket, 'to'>;

/** Announces the TMs. A TM who takes over mid turn also gets the taboo words to buzz. */
export function broadcastTabooMasters({ room, emitter }: { room: AdtabooRoom; emitter: RoomEmitter }) {
  emitter.to(room.code).emit('taboo-master:updated', { tabooMasters: room.tabooMasters });
  if (!room.game || (room.game.phase !== GamePhase.CLUING_A && room.game.phase !== GamePhase.CLUING_B)) return;
  const cluingTeam = room.getCluingTeam()!;
  const watcherId = room.tabooMasters[room.getOpposingTeam(cluingTeam)];
  const watcher = watcherId ? room.getPlayer(watcherId) : undefined;
  if (!watcher) return;
  const challenge = room.game.challenges[cluingTeam];
  emitter.to(watcher.socketId).emit('clue:start', {
    clueGiverId: challenge.clueGiverId,
    timerEnd: room.game.timerEnd,
    phase: room.game.phase,
    team: cluingTeam,
    cards: challenge.cards.map((c) => ({ word: c.word, result: c.result })),
    tabooWords: challenge.tabooWords,
    tabooBuzzes: challenge.tabooBuzzes,
  });
}
