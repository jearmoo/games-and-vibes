import { clearSession, clientLogger, homePath, roomPath, saveSession } from '@games/client-core';
import { InterferencePhase } from '@games/interference-shared';
import type { InterferencePlayerDTO, JoinedPayload, RejoinedPayload } from '@games/interference-shared';
import { socket, autoReconnecting, clearAutoReconnecting, reconnectExpired } from './socket';
import { useGameStore, initialState } from './store';
import { SESSION_KEY } from './constants';

function persistSession() {
  const { roomCode, playerId, playerName } = useGameStore.getState();
  if (!roomCode || !playerId) return;
  saveSession(SESSION_KEY, { roomCode, playerId, playerName });
}

function enterRoom({ roomCode, playerId, room }: JoinedPayload) {
  const me = room.players.find((p) => p.id === playerId);
  useGameStore.setState((s) => ({ roomCode, playerId, room, playerName: me?.name ?? s.playerName }));
  persistSession();
  window.history.replaceState(null, '', roomPath(roomCode));
}

/** Rejoin and mid game join carry the full per player snapshot, so any phase is rebuilt from the payload alone. */
function enterRoomWithGame(payload: RejoinedPayload) {
  useGameStore.setState({ game: payload.game });
  enterRoom(payload);
}

function signOut(reason: string) {
  socket.disconnect();
  clearSession(SESSION_KEY);
  useGameStore.setState((s) => ({ ...initialState, playerName: s.playerName, kickReason: reason }));
  window.history.replaceState(null, '', homePath());
}

/** Drop the room and land on a working home screen, keeping the connection state and the saved name. */
function returnHome(message: string) {
  clearSession(SESSION_KEY);
  useGameStore.setState((s) => ({ ...initialState, connected: s.connected, playerName: s.playerName, error: message }));
  window.history.replaceState(null, '', homePath());
}

function patchPlayers(update: (players: InterferencePlayerDTO[]) => InterferencePlayerDTO[]) {
  useGameStore.setState((s) => (s.room ? { room: { ...s.room, players: update(s.room.players) } } : {}));
}

function setConnected({ playerId, connected }: { playerId: string; connected: boolean }) {
  patchPlayers((players) => players.map((p) => (p.id === playerId ? { ...p, connected } : p)));
}

socket.on('connect', () => {
  useGameStore.setState({ connected: true });
  if (!reconnectExpired.current) return;
  // createSocket already dropped the saved session and skipped the rejoin. Only a player who was in a room needs telling.
  reconnectExpired.current = false;
  if (!useGameStore.getState().roomCode) return;
  returnHome('You were disconnected too long. Please rejoin.');
});
socket.on('disconnect', (reason) => {
  useGameStore.setState({ connected: false });
  // The Worker lets go of tabs nobody has used for 30 minutes. Socket.IO does not reconnect after that by itself.
  if (reason === 'io server disconnect') signOut('Nobody played for 30 minutes, so the connection was closed.');
});

socket.on('session:taken-over', () =>
  signOut('You opened this room on another tab or device, so this one was signed out.'),
);
socket.on('room:kicked', () => {
  const phase = useGameStore.getState().game?.phase ?? InterferencePhase.LOBBY;
  const barred = phase !== InterferencePhase.LOBBY && phase !== InterferencePhase.GAME_OVER;
  signOut(
    barred
      ? 'The host removed you from the room. You can rejoin once the room is back in the lobby.'
      : 'The host removed you from the room. You can rejoin with the room code.',
  );
});

socket.on('room:created', enterRoom);
socket.on('room:joined', enterRoom);
socket.on('room:rejoined', (payload) => {
  clearAutoReconnecting();
  enterRoomWithGame(payload);
});
socket.on('room:mid-game-joined', enterRoomWithGame);

socket.on('room:player-joined', ({ player }) => patchPlayers((players) => [...players, player]));
// Leave and kick both arrive as room:player-left, so the notice names who is gone without saying why.
socket.on('room:player-left', ({ playerId, hostId, players }) => {
  useGameStore.setState((s) => {
    if (!s.room) return {};
    const name = s.room.players.find((p) => p.id === playerId)?.name;
    const notice =
      name && playerId !== s.playerId ? { id: (s.notice?.id ?? 0) + 1, text: `${name} left the room.` } : s.notice;
    return { room: { ...s.room, hostId, players }, notice };
  });
});
socket.on('room:player-disconnected', ({ playerId }) => setConnected({ playerId, connected: false }));
socket.on('room:player-reconnected', ({ players }) => patchPlayers(() => players));
socket.on('room:host-updated', ({ hostId }) => {
  useGameStore.setState((s) => (s.room ? { room: { ...s.room, hostId } } : {}));
});

socket.on('team:updated', ({ players }) => patchPlayers(() => players));
socket.on('settings:updated', ({ settings }) => {
  useGameStore.setState((s) => (s.room ? { room: { ...s.room, settings } } : {}));
});

// A snapshot or reset still in flight after leaving must not pull the player back into a ghost room.
socket.on('game:state', (game) => useGameStore.setState((s) => (s.roomCode ? { game } : {})));

socket.on('game:reset', ({ room }) => {
  useGameStore.setState((s) => (s.roomCode ? { room, game: null } : {}));
});

socket.on('room:error', ({ message }) => {
  if (autoReconnecting.current) {
    clearAutoReconnecting();
    if (message === 'Room not found') {
      returnHome('Your game room has expired.');
      return;
    }
  }
  clientLogger.error('room', 'Room error', { message });
  useGameStore.getState().setError(message);
});
