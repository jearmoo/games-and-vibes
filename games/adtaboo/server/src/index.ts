import { createGameServer, RoomManager, MetricsCollector, JsonFileStore, logger } from '@games/server-core';
import { AdtabooRoom } from './AdtabooRoom.js';
import { registerSetupHandlers } from './handlers/setupHandlers.js';
import { registerGameHandlers, handleTurnEnd } from './handlers/gameHandlers.js';
import { registerAdtabooLobbyHandlers } from './handlers/lobbyHandlers.js';
import { handlePlayerKicked } from './handlers/departureHandlers.js';
import { buildGameState } from './buildGameState.js';

const ROOMS_PATH = process.env.ROOMS_PATH || '/data/rooms.json';
const METRICS_PATH = process.env.METRICS_PATH || '/data/metrics.json';

const roomStore = new JsonFileStore(ROOMS_PATH);
const metricsStore = new JsonFileStore(METRICS_PATH);
const metrics = new MetricsCollector(metricsStore);

const rooms = new RoomManager<AdtabooRoom>({
  store: roomStore,
  snapshotPath: ROOMS_PATH,
  roomFactory: (code, hostId) => new AdtabooRoom(code, hostId),
  roomFromJSON: (data) => AdtabooRoom.fromJSON(data),
});

createGameServer<AdtabooRoom>({
  gameName: 'Adversarial Taboo',
  rooms,
  metrics,

  registerGameHandlers: (ctx) => {
    registerAdtabooLobbyHandlers(ctx);
    registerSetupHandlers(ctx);
    registerGameHandlers(ctx);
  },

  lobbyCallbacks: {
    buildGameState,
    onPlayerReconnect: (room, playerId, io) => {
      const player = room.getPlayer(playerId);
      if (!player?.team || !room.game) return;
      const newTM = room.ensureTabooMaster(player.team);
      if (newTM) {
        io.to(room.code).emit('taboo-master:updated', { tabooMasters: room.tabooMasters });
      }
    },
    onMidGameJoin: (room, playerId) => {
      logger.info('game', 'Mid-game player awaiting team selection', {
        room: room.code,
        player: room.getPlayer(playerId)?.name,
      });
    },
    onPlayerKicked: (room, kickedId, io) => handlePlayerKicked({ room, kickedId, io }),
  },

  onRoomRestored: (room, io) => {
    const cluingTeam = room.getCluingTeam();
    if (cluingTeam && room.game?.timerEnd) {
      const remaining = room.game.timerEnd - Date.now();
      const cb = () => handleTurnEnd(room, cluingTeam, io);
      if (remaining > 0) {
        room.restoreTimer(remaining, cb);
      } else {
        // Timer expired during restart — delay to allow clients to reconnect first
        room.restoreTimer(3000, cb);
      }
    }
  },
});
