import { createGameServer, RoomManager, MetricsCollector, JsonFileStore, logger } from '@games/server-core';
import { InterferenceEvent, GAME_DISPLAY_NAME } from '@games/interference-shared';
import { InterferenceRoom } from './InterferenceRoom.js';
import { attachRoom, broadcastState } from './broadcastState.js';
import { registerGameHandlers } from './handlers/gameHandlers.js';

const ROOMS_PATH = process.env.ROOMS_PATH || '/data/rooms.json';
const METRICS_PATH = process.env.METRICS_PATH || '/data/metrics.json';

const roomStore = new JsonFileStore(ROOMS_PATH);
const metricsStore = new JsonFileStore(METRICS_PATH);
const metrics = new MetricsCollector(metricsStore);

const rooms = new RoomManager<InterferenceRoom>({
  store: roomStore,
  snapshotPath: ROOMS_PATH,
  roomFactory: (code, hostId) => new InterferenceRoom(code, hostId),
  roomFromJSON: (data) => InterferenceRoom.fromJSON(data),
});

createGameServer<InterferenceRoom>({
  port: parseInt(process.env.PORT || '4090', 10),
  gameName: GAME_DISPLAY_NAME,
  rooms,
  metrics,

  registerGameHandlers,

  lobbyCallbacks: {
    buildGameState: (room, playerId) => room.getViewFor({ playerId }),
    onPlayerReconnect: (room, _playerId, io) => {
      room.handlePlayerReconnected();
      broadcastState({ room, io });
    },
    onMidGameJoin: (room, playerId, io) => {
      if (room.handleMidGameJoin({ playerId })) {
        io.to(room.code).emit(InterferenceEvent.TeamUpdated, { players: room.playerDTOs() });
      }
      logger.info('game', 'Mid-game player joined, plays from next round', {
        room: room.code,
        player: room.getPlayer(playerId)?.name,
      });
    },
  },

  connectionCallbacks: {
    onPlayerDisconnect: (room, _playerId, io) => {
      room.reconcile();
      broadcastState({ room, io });
    },
  },

  onRoomRestored: (room, io) => {
    attachRoom({ room, io });
    room.restoreTimer();
  },
});
