import { createGameServer, RoomManager, MetricsCollector, JsonFileStore } from '@games/server-core';
import { GAME_DISPLAY_NAME } from '@games/interference-shared';
import { InterferenceRoom } from './InterferenceRoom.js';
import { INTERFERENCE_CALLBACKS, restoreRoom } from './gameCallbacks.js';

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
  port: parseInt(process.env.PORT || '4100', 10),
  gameName: GAME_DISPLAY_NAME,
  rooms,
  metrics,

  ...INTERFERENCE_CALLBACKS,

  onRoomRestored: (room, io) => restoreRoom({ room, io }),
});
