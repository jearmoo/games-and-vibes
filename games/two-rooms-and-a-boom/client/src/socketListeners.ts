import { clearSession, clientLogger, saveSession } from '@games/client-core';
import {
  TwoRoomsEvent,
  type GameStartedPayload,
  type TwoRoomsPlayerDTO,
  type TwoRoomsRoomDTO,
  type UpdateRolesPayload,
} from '@games/two-rooms-and-a-boom-shared';
import { SESSION_KEY } from './constants';
import { autoReconnecting, clearAutoReconnecting, reconnectExpired, socket } from './socket';
import { useGameStore } from './store';

const log = clientLogger;

/** Drop the room and land on the home screen with a message, keeping the connection state and the saved name. */
function returnHome({ kickReason, error }: { kickReason?: string; error?: string }): void {
  clearSession(SESSION_KEY);
  useGameStore.getState().reset();
  useGameStore.setState({ kickReason: kickReason ?? null, error: error ?? null });
  window.history.replaceState(null, '', '/');
}

socket.on('connect', () => {
  useGameStore.getState().setConnected(true);
  if (!reconnectExpired.current) return;
  // createSocket already dropped the saved session and skipped the rejoin. Only a player who was in a room needs telling.
  reconnectExpired.current = false;
  if (!useGameStore.getState().roomCode) return;
  returnHome({ error: 'You were disconnected too long. Please rejoin.' });
});
socket.on('disconnect', () => useGameStore.getState().setConnected(false));

// Both end this connection for good; the KickedScreen reconnects when the player goes back home.
socket.on('session:taken-over', () => {
  socket.disconnect();
  returnHome({ kickReason: 'You opened this room in another tab or device.' });
});

socket.on('room:kicked', () => {
  socket.disconnect();
  returnHome({ kickReason: 'You were removed from the room by the host.' });
});

socket.on('room:error', ({ message }: { message: string }) => {
  if (autoReconnecting.current) {
    clearAutoReconnecting();
    if (message === 'Room not found') {
      returnHome({ error: 'Your game room has expired.' });
      return;
    }
  }
  useGameStore.getState().setError(message);
});

function applyJoin(payload: {
  roomCode: string;
  playerId: string;
  room: TwoRoomsRoomDTO;
  game?: GameStartedPayload | null;
}): void {
  const { roomCode, playerId, room, game } = payload;
  const playerName = useGameStore.getState().playerName || room.players.find((p) => p.id === playerId)?.name || '';
  saveSession(SESSION_KEY, { roomCode, playerId, playerName });
  useGameStore.setState({
    roomCode,
    playerId,
    room,
    playerName,
    myRole: game?.role ?? null,
    error: null,
  });
  window.history.replaceState(null, '', `/${roomCode}`);
}

socket.on('room:created', applyJoin);
socket.on('room:joined', applyJoin);
socket.on('room:rejoined', (payload) => {
  clearAutoReconnecting();
  applyJoin(payload);
});
socket.on('room:mid-game-joined', applyJoin);

socket.on('room:player-joined', ({ player }: { player: TwoRoomsPlayerDTO }) => {
  useGameStore.setState((s) =>
    s.room ? { room: { ...s.room, players: [...s.room.players.filter((p) => p.id !== player.id), player] } } : {},
  );
});

socket.on('room:player-left', ({ hostId, players }: { hostId: string; players: TwoRoomsPlayerDTO[] }) => {
  useGameStore.setState((s) => (s.room ? { room: { ...s.room, hostId, players } } : {}));
});

socket.on('room:player-disconnected', ({ playerId }: { playerId: string }) => {
  useGameStore.setState((s) =>
    s.room
      ? {
          room: { ...s.room, players: s.room.players.map((p) => (p.id === playerId ? { ...p, connected: false } : p)) },
        }
      : {},
  );
});

socket.on('room:player-reconnected', ({ players }: { players: TwoRoomsPlayerDTO[] }) => {
  useGameStore.setState((s) => (s.room ? { room: { ...s.room, players } } : {}));
});

socket.on('room:host-updated', ({ hostId }: { hostId: string }) => {
  useGameStore.setState((s) => (s.room ? { room: { ...s.room, hostId } } : {}));
});

socket.on(TwoRoomsEvent.RolesUpdated, ({ selectedItemIds }: UpdateRolesPayload) => {
  useGameStore.setState((s) =>
    s.room ? { room: { ...s.room, settings: { ...s.room.settings, selectedItemIds } } } : {},
  );
});

socket.on(TwoRoomsEvent.GameStarted, ({ phase, role, assignedCount, composition }: GameStartedPayload) => {
  useGameStore.setState((s) =>
    s.room ? { room: { ...s.room, phase, assignedCount, composition }, myRole: role } : { myRole: role },
  );
});

socket.on(TwoRoomsEvent.BackToLobby, () => {
  useGameStore.setState((s) =>
    s.room
      ? { room: { ...s.room, phase: 'lobby', assignedCount: 0, composition: [] }, myRole: null }
      : { myRole: null },
  );
});

log.info('socket', 'Two Rooms and a Boom listeners registered');
