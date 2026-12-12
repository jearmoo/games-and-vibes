import { createGameServer, RoomManager, MetricsCollector, JsonFileStore, logger } from '@games/server-core';
import { CaveRoom } from './CaveRoom.js';
import { registerCaveLobbyHandlers } from './handlers/lobbyHandlers.js';
import { registerGameHandlers, handleTurnEnd, handleCluerRemoved } from './handlers/gameHandlers.js';
import { GamePhase } from '@games/odes-for-cave-men-shared';
import { getRandomWords } from './words/index.js';

const ROOMS_PATH = process.env.ROOMS_PATH || '/data/rooms.json';
const METRICS_PATH = process.env.METRICS_PATH || '/data/metrics.json';

const roomStore = new JsonFileStore(ROOMS_PATH);
const metricsStore = new JsonFileStore(METRICS_PATH);
const metrics = new MetricsCollector(metricsStore);

const rooms = new RoomManager<CaveRoom>({
  store: roomStore,
  snapshotPath: ROOMS_PATH,
  roomFactory: (code, hostId) => new CaveRoom(code, hostId),
  roomFromJSON: (data) => CaveRoom.fromJSON(data),
});

function buildGameState(room: CaveRoom, playerId: string) {
  return room.gameStateFor(playerId);
}

createGameServer<CaveRoom>({
  gameName: 'Odes for Cave Men',
  port: parseInt(process.env.PORT || '4060', 10),
  rooms,
  metrics,

  registerGameHandlers: (ctx) => {
    registerCaveLobbyHandlers(ctx, buildGameState);
    registerGameHandlers(ctx);
  },

  lobbyCallbacks: {
    buildGameState,
    onPlayerKicked: (room, removedId, io) => handleCluerRemoved({ room, removedId, io }),
    onMidGameJoin: (room, playerId) => {
      logger.info('game', 'Mid-game player awaiting team selection', {
        room: room.code,
        player: room.getPlayer(playerId)?.name,
      });
    },
  },

  connectionCallbacks: {
    onPlayerDisconnect: (room, playerId, io) => {
      const player = room.getPlayer(playerId);
      if (!player?.team || !room.game) return;

      // Cluer disconnected during play — timer continues, they can rejoin
      if (room.game.phase === GamePhase.PLAYING && room.game.cluerId === playerId) {
        logger.info('conn', 'Cluer disconnected during play, timer continues', {
          room: room.code,
          team: room.game.playingTeam,
          player: player.name,
          timerEnd: room.game.timerEnd,
        });
      }
    },
  },

  customRoutes: (app) => {
    app.get('/api/words', (req, res) => {
      const count = Math.min(Math.max(parseInt(String(req.query.count)) || 5, 1), 20);
      const words = getRandomWords(count, new Set());
      res.json(words.map((w) => ({ word1: w.word1, word3: w.word3 })));
    });
  },

  onRoomRestored: (room, io) => {
    if (room.game?.phase === GamePhase.PLAYING && room.game.timerEnd) {
      const remaining = room.game.timerEnd - Date.now();
      const cb = () => handleTurnEnd({ room, io });
      if (remaining > 0) {
        room.restoreTimer(remaining, cb);
      } else {
        room.restoreTimer(3000, cb);
      }
    }
  },
});
