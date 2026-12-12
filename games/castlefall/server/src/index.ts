import { createGameServer, RoomManager, MetricsCollector, JsonFileStore, logger } from '@games/server-core';
import { CastlefallPhase } from '@games/castlefall-shared';
import { CastlefallRoom } from './CastlefallRoom.js';
import { armGuessTimer, registerGameHandlers } from './handlers/gameHandlers.js';

const ROOMS_PATH = process.env.ROOMS_PATH || '/data/rooms.json';
const METRICS_PATH = process.env.METRICS_PATH || '/data/metrics.json';

const roomStore = new JsonFileStore(ROOMS_PATH);
const metricsStore = new JsonFileStore(METRICS_PATH);
const metrics = new MetricsCollector(metricsStore);

const rooms = new RoomManager<CastlefallRoom>({
  store: roomStore,
  snapshotPath: ROOMS_PATH,
  roomFactory: (code, hostId) => new CastlefallRoom(code, hostId),
  roomFromJSON: (data) => CastlefallRoom.fromJSON(data),
});

createGameServer<CastlefallRoom>({
  port: parseInt(process.env.PORT || '4070', 10),
  gameName: 'Castlefall',
  rooms,
  metrics,

  registerGameHandlers,

  // A guess open at restart keeps its remaining time (or fails at once if the timer ran out while down)
  onRoomRestored: (room, io) => {
    if (room.phase !== CastlefallPhase.ROUND || !room.guessing) return;
    armGuessTimer({ room, io, metrics });
  },

  lobbyCallbacks: {
    buildGameState: (room, playerId) => room.buildRejoinState({ playerId }),
    onMidGameJoin: (room, playerId) => {
      logger.info('game', 'Mid-game player joined as spectator until next round', {
        room: room.code,
        player: room.getPlayer(playerId)?.name,
      });
    },
  },
});
