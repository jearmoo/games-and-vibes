import type { Server } from 'socket.io';
import { logger } from '@games/server-core';
import type { GameConnectionOptions } from '@games/server-core';
import { InterferenceEvent } from '@games/interference-shared';
import type { InterferenceRoom } from './InterferenceRoom.js';
import { attachRoom, broadcastState } from './broadcastState.js';
import { registerGameHandlers } from './handlers/gameHandlers.js';

/** How Interference plugs into server-core, the same on the Node server and the Cloudflare Worker. */
export const INTERFERENCE_CALLBACKS: Omit<GameConnectionOptions<InterferenceRoom>, 'rooms' | 'metrics'> = {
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
};

export function restoreRoom({ room, io }: { room: InterferenceRoom; io: Server }): void {
  attachRoom({ room, io });
  room.restoreTimer();
}
