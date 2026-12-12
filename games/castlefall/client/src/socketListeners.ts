import { socket, autoReconnecting, clearAutoReconnecting, onReconnectExpired } from './socket';
import { useGameStore, initialState, SESSION_KEY } from './store';
import { CastlefallEvent, CastlefallPhase } from '@games/castlefall-shared';
import type {
  CastlefallPlayerDTO,
  CastlefallRejoinGame,
  CastlefallRoomDTO,
  ReadyUpdatedPayload,
  RoundEndedPayload,
  RoundStartedPayload,
  RoundUpdatedPayload,
  SettingsUpdatedPayload,
} from '@games/castlefall-shared';
import { clientLogger, RECONNECT_EXPIRED_MESSAGE } from '@games/client-core';

function saveSession() {
  const { roomCode, playerId, playerName } = useGameStore.getState();
  if (roomCode && playerId) {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ roomCode, playerId, playerName }));
  }
}

function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

/** Back to the home screen with a message, keeping the room code in the URL so rejoining is one tap. */
function returnHome({ message, roomCode }: { message: string; roomCode: string | null }) {
  clearSession();
  useGameStore.setState((s) => ({ ...initialState, connected: s.connected, playerName: s.playerName, error: message }));
  window.history.replaceState(null, '', roomCode ? `/${roomCode}` : '/');
}

/** A rejoin snapshot replaces every piece of local round state, so nothing from before the outage survives. */
function roundStateFrom(game: CastlefallRejoinGame | null) {
  return {
    publicRound: game?.public ?? null,
    privateRound: game?.private ?? null,
    reveal: game?.reveal ?? null,
    readyIds: game?.readyIds ?? [],
  };
}

onReconnectExpired(() => {
  const { roomCode } = useGameStore.getState();
  if (!roomCode) return;
  returnHome({ message: RECONNECT_EXPIRED_MESSAGE, roomCode });
});

// Connection
socket.on('connect', () => {
  useGameStore.setState({ connected: true });
});
// Actions wait for the rejoin after a reconnect: until then the server does not know this socket
socket.on('disconnect', () => {
  useGameStore.setState({ connected: false, synced: false });
});

// Session takeover
socket.on('session:taken-over', () => {
  socket.disconnect();
  clearSession();
  useGameStore.setState({
    ...initialState,
    kickReason: 'You opened this room on another tab or device.',
  });
  window.history.replaceState(null, '', '/');
});

// Kicked by host
socket.on('room:kicked', () => {
  socket.disconnect();
  clearSession();
  useGameStore.setState({
    ...initialState,
    kickReason: 'The host removed you from the keep.',
  });
  window.history.replaceState(null, '', '/');
});

// Room lifecycle (BaseRoom standard events)
socket.on(
  'room:created',
  ({ roomCode, playerId, room }: { roomCode: string; playerId: string; room: CastlefallRoomDTO }) => {
    useGameStore.setState({ roomCode, playerId, room, synced: true });
    saveSession();
    window.history.replaceState(null, '', `/${roomCode}`);
  },
);

socket.on(
  'room:joined',
  ({ roomCode, playerId, room }: { roomCode: string; playerId: string; room: CastlefallRoomDTO }) => {
    useGameStore.setState({
      roomCode,
      playerId,
      room,
      synced: true,
      publicRound: room.round,
      privateRound: null,
      reveal: room.reveal,
      readyIds: room.readyIds,
    });
    saveSession();
    window.history.replaceState(null, '', `/${roomCode}`);
  },
);

socket.on(
  'room:rejoined',
  ({
    roomCode,
    playerId,
    room,
    game,
  }: {
    roomCode: string;
    playerId: string;
    room: CastlefallRoomDTO;
    game: CastlefallRejoinGame | null;
  }) => {
    clearAutoReconnecting();
    const me = room.players.find((p) => p.id === playerId);
    const currentName = useGameStore.getState().playerName;
    useGameStore.setState({
      roomCode,
      playerId,
      room,
      playerName: me?.name || currentName,
      synced: true,
      ...roundStateFrom(game),
    });
    saveSession();
    window.history.replaceState(null, '', `/${roomCode}`);
  },
);

socket.on(
  'room:mid-game-joined',
  ({
    roomCode,
    playerId,
    room,
    game,
  }: {
    roomCode: string;
    playerId: string;
    room: CastlefallRoomDTO;
    game: CastlefallRejoinGame | null;
  }) => {
    useGameStore.setState({ roomCode, playerId, room, synced: true, ...roundStateFrom(game) });
    saveSession();
    window.history.replaceState(null, '', `/${roomCode}`);
  },
);

// Player roster updates — patch the embedded room DTO
socket.on('room:player-joined', ({ player }: { player: CastlefallPlayerDTO }) => {
  useGameStore.setState((s) => (s.room ? { room: { ...s.room, players: [...s.room.players, player] } } : {}));
});
socket.on('room:player-left', ({ hostId, players }: { hostId: string; players: CastlefallPlayerDTO[] }) => {
  useGameStore.setState((s) => (s.room ? { room: { ...s.room, hostId, players } } : {}));
});
socket.on('room:player-disconnected', ({ playerId: pid }: { playerId: string }) => {
  useGameStore.setState((s) => {
    if (!s.room) return {};
    return { room: { ...s.room, players: s.room.players.map((p) => (p.id === pid ? { ...p, connected: false } : p)) } };
  });
});
// The roster, not a patch by id: a player who left mid game and rejoins is no longer in the local list
socket.on('room:player-reconnected', ({ players }: { players: CastlefallPlayerDTO[] }) => {
  useGameStore.setState((s) => (s.room ? { room: { ...s.room, players } } : {}));
});
socket.on('room:host-updated', ({ hostId }: { hostId: string }) => {
  useGameStore.setState((s) => (s.room ? { room: { ...s.room, hostId } } : {}));
});

// Lobby settings updates
socket.on(CastlefallEvent.SettingsUpdated, ({ settings }: SettingsUpdatedPayload) => {
  useGameStore.setState((s) => (s.room ? { room: { ...s.room, settings } } : {}));
});

socket.on('room:error', ({ message }: { message: string }) => {
  if (autoReconnecting.current) {
    clearAutoReconnecting();
    const { roomCode } = useGameStore.getState();
    if (message === 'Room not found') {
      clearSession();
      if (roomCode) returnHome({ message: 'Your game room has expired.', roomCode: null });
      return;
    }
    // A rejoin refused mid game (kicked until the lobby) must not leave a stale game screen behind
    if (roomCode) {
      returnHome({ message, roomCode });
      return;
    }
  }
  clientLogger.error('room', 'Room error', { message });
  useGameStore.getState().setError(message);
});

// Castlefall game events
socket.on(
  CastlefallEvent.RoundStarted,
  ({ public: pub, private: priv, players, roundsPlayed }: RoundStartedPayload) => {
    useGameStore.setState((s) => ({
      publicRound: pub,
      privateRound: priv,
      reveal: null,
      readyIds: [],
      room: s.room
        ? { ...s.room, phase: CastlefallPhase.ROUND, round: pub, reveal: null, readyIds: [], players, roundsPlayed }
        : s.room,
    }));
  },
);

socket.on(CastlefallEvent.RoundUpdated, ({ public: pub, players }: RoundUpdatedPayload) => {
  useGameStore.setState((s) => ({
    publicRound: pub,
    room: s.room ? { ...s.room, round: pub, players } : s.room,
  }));
});

socket.on(CastlefallEvent.RoundEnded, ({ reveal, players }: RoundEndedPayload) => {
  useGameStore.setState((s) => ({
    reveal,
    publicRound: null,
    privateRound: null,
    readyIds: [],
    room: s.room ? { ...s.room, phase: CastlefallPhase.GAME_OVER, round: null, reveal, readyIds: [], players } : s.room,
  }));
});

socket.on(CastlefallEvent.ReadyUpdated, ({ readyIds }: ReadyUpdatedPayload) => {
  useGameStore.setState((s) => ({ readyIds, room: s.room ? { ...s.room, readyIds } : s.room }));
});

socket.on(CastlefallEvent.NewRound, () => {
  useGameStore.setState((s) => ({
    publicRound: null,
    privateRound: null,
    reveal: null,
    readyIds: [],
    room: s.room ? { ...s.room, phase: CastlefallPhase.LOBBY, round: null, reveal: null, readyIds: [] } : s.room,
  }));
});
