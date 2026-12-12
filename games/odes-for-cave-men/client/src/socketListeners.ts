import { socket, autoReconnecting, clearAutoReconnecting, onReconnectExpired } from './socket';
import { useGameStore, initialState, SESSION_KEY } from './store';
import type { ReviewCard } from './store';
import { clientLogger, RECONNECT_EXPIRED_MESSAGE } from '@games/client-core';
import type { WordCard, TeamId } from '@games/odes-for-cave-men-shared';
import { playSound, noteBonkOther, shouldSuppressSelfBonk } from './sounds';

function toReviewCards(cards: WordCard[]): ReviewCard[] {
  return cards.map((c) => ({ ...c, originalPoints: c.points }));
}

function saveSession() {
  const { roomCode, playerId, playerName } = useGameStore.getState();
  if (roomCode && playerId) {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ roomCode, playerId, playerName }));
  }
}

// Connection
socket.on('connect', () => {
  useGameStore.setState({ connected: true });
});
socket.on('disconnect', () => {
  useGameStore.setState({ connected: false });
});

function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

// Back after more than the reconnect window: the saved session is already gone, so land on the join form for this room
onReconnectExpired(() => {
  const { roomCode, connected, playerName } = useGameStore.getState();
  if (!roomCode) return;
  useGameStore.setState({ ...initialState, connected, playerName });
  useGameStore.getState().setError(RECONNECT_EXPIRED_MESSAGE);
  window.history.replaceState(null, '', `/${roomCode}`);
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
    kickReason: 'You were kicked from the room by the host.',
  });
  window.history.replaceState(null, '', '/');
});

// Room lifecycle
socket.on('room:created', ({ roomCode, playerId, room }) => {
  useGameStore.setState({
    roomCode,
    playerId,
    hostId: room.hostId,
    players: room.players,
    settings: room.settings,
    teamNames: room.teamNames,
    phase: 'LOBBY',
  });
  saveSession();
  window.history.replaceState(null, '', `/${roomCode}`);
});

socket.on('room:joined', ({ roomCode, playerId, room }) => {
  useGameStore.setState({
    roomCode,
    playerId,
    hostId: room.hostId,
    players: room.players,
    settings: room.settings,
    teamNames: room.teamNames,
    phase: room.phase || 'LOBBY',
  });
  saveSession();
  window.history.replaceState(null, '', `/${roomCode}`);
});

// Mid-game join: the player has no team yet, so the router shows the team picker
socket.on('room:mid-game-joined', ({ roomCode, playerId, room, game }) => {
  useGameStore.setState({
    roomCode,
    playerId,
    hostId: room.hostId,
    players: room.players,
    settings: room.settings,
    teamNames: room.teamNames,
    phase: room.phase,
    // The header shows the live score and playing team while the joiner picks a team
    ...(game && {
      round: game.round,
      scores: game.scores,
      playingTeam: game.playingTeam,
      roundHistory: game.roundHistory ?? [],
    }),
  });
  saveSession();
  window.history.replaceState(null, '', `/${roomCode}`);
});

// Mid-game joiner picked a team — receive full game state
socket.on('room:mid-game-ready', ({ game, room }) => {
  const { playerId } = useGameStore.getState();
  if (!playerId || !game) return;
  const update: Record<string, unknown> = {
    hostId: room.hostId,
    players: room.players,
    settings: room.settings,
    teamNames: room.teamNames,
    phase: game.phase,
    round: game.round,
    scores: game.scores,
    playingTeam: game.playingTeam,
    cluerId: game.cluerId,
    timerEnd: game.timerEnd,
    roundHistory: game.roundHistory ?? [],
  };

  const me = room.players.find((p: { id: string }) => p.id === playerId);
  const myTeam = me?.team as TeamId | null;

  update.cluerName = game.cluerName;

  if (game.phase === 'PLAYING' && myTeam) {
    if (myTeam === game.playingTeam) {
      update.role = playerId === game.cluerId ? 'cluer' : 'guesser';
    } else {
      update.role = 'opponent';
    }
    update.currentWord = game.currentWord;
    update.wordsResolved = game.currentWordIndex;
  }

  useGameStore.setState(update);
});

socket.on('room:rejoined', ({ roomCode, playerId, room, game }) => {
  clearAutoReconnecting();
  const update: Record<string, unknown> = {
    roomCode,
    playerId,
    hostId: room.hostId,
    players: room.players,
    settings: room.settings,
    teamNames: room.teamNames,
    phase: room.phase || 'LOBBY',
  };
  if (game) {
    update.phase = game.phase;
    update.round = game.round;
    update.scores = game.scores;
    update.timerEnd = game.timerEnd;
    update.cluerId = game.cluerId;
    update.playingTeam = game.playingTeam;
    update.cluerName = game.cluerName;
    if (game.roundHistory) update.roundHistory = game.roundHistory;

    const me = room.players.find((p: { id: string }) => p.id === playerId);
    const myTeam = me?.team as TeamId | null;

    if (game.phase === 'READY') {
      update.role = null;
    } else if (game.phase === 'PLAYING' && myTeam) {
      if (myTeam === game.playingTeam) {
        update.role = playerId === game.cluerId ? 'cluer' : 'guesser';
      } else {
        update.role = 'opponent';
      }
      // The server sends the word only to the cluer and opponents
      update.currentWord = game.currentWord;
      update.wordsResolved = game.currentWordIndex;
    } else if (game.phase === 'REVIEW') {
      update.reviewCards = toReviewCards(game.reviewCards);
      update.role = playerId === game.cluerId ? 'cluer' : null;
    }
  }
  useGameStore.setState(update);
  saveSession();
  window.history.replaceState(null, '', `/${roomCode}`);
});

// Player updates
socket.on('room:player-joined', ({ player }) => {
  useGameStore.setState((s) => ({ players: [...s.players, player] }));
});
socket.on('room:player-left', ({ hostId, players }) => {
  useGameStore.setState({ players, hostId });
});
socket.on('room:player-disconnected', ({ playerId: pid }) => {
  useGameStore.setState((s) => ({
    players: s.players.map((p) => (p.id === pid ? { ...p, connected: false } : p)),
  }));
});
// The roster, not a patch by id: a player who left mid game and rejoins is no longer in the local list
socket.on('room:player-reconnected', ({ players }) => {
  useGameStore.setState({ players });
});
socket.on('room:host-updated', ({ hostId }) => {
  useGameStore.setState({ hostId });
});

// Lobby
socket.on('team:updated', ({ players }) => {
  useGameStore.setState({ players });
});
socket.on('team-names:updated', ({ teamNames }) => {
  useGameStore.setState({ teamNames });
});
socket.on('settings:updated', ({ settings }) => {
  useGameStore.setState({ settings });
});
socket.on('room:error', ({ message }) => {
  if (autoReconnecting.current) {
    clearAutoReconnecting();
    if (message === 'Room not found') {
      localStorage.removeItem(SESSION_KEY);
      return;
    }
  }
  clientLogger.error('room', 'Room error', { message });
  useGameStore.getState().setError(message);
});

// Turn ready — cluer chosen, waiting for them to start
socket.on('turn:ready', ({ cluerId, cluerName, playingTeam, scores, round, roundHistory }) => {
  useGameStore.setState({
    phase: 'READY',
    cluerId,
    cluerName,
    playingTeam,
    scores,
    roundHistory: roundHistory ?? [],
    round,
    role: null,
    currentWord: null,
    timerEnd: null,
    wordsResolved: 0,
    reviewCards: [],
    bonkFlash: false,
  });
});

// Cluer changed during READY phase
socket.on('turn:cluer-changed', ({ cluerId, cluerName }) => {
  useGameStore.setState({ cluerId, cluerName });
});

// Turn started — role-specific payload
socket.on('turn:started', ({ role, word, timerEnd, cluerId, playingTeam }) => {
  useGameStore.setState({
    phase: 'PLAYING',
    role,
    currentWord: word,
    timerEnd,
    cluerId,
    playingTeam,
    wordsResolved: 0,
    bonkFlash: false,
  });
});

// Word resolved: the cluer hears how it scored
socket.on('word:resolved', ({ result, points, scores }) => {
  useGameStore.setState((s) => ({
    scores,
    wordsResolved: s.wordsResolved + 1,
    currentWord: s.role === 'guesser' ? null : s.currentWord,
  }));
  if (useGameStore.getState().role !== 'cluer') return;
  if (result === 'correct' && points === 3) playSound('point-3');
  else if (result === 'correct' && points === 1) playSound('point-1');
  else if (result === 'skipped') playSound('skip');
  else if (result === 'bonked' && !shouldSuppressSelfBonk()) playSound('bonk-self');
});

// Next word (cluer and opponents get this)
socket.on('word:next', ({ word }) => {
  useGameStore.setState({ currentWord: word });
});

// Bonk flash (only cluer receives this)
socket.on('bonk:flash', () => {
  if (useGameStore.getState().role === 'cluer') {
    noteBonkOther();
    playSound('bonk-other');
  }
  useGameStore.setState({ bonkFlash: true });
  setTimeout(() => useGameStore.setState({ bonkFlash: false }), 600);
});

// Turn ended, enter review
socket.on('turn:review', ({ cards, scores, cluerId, cluerName, playingTeam }) => {
  const myId = useGameStore.getState().playerId;
  useGameStore.setState({
    phase: 'REVIEW',
    reviewCards: toReviewCards(cards),
    scores,
    cluerId,
    cluerName,
    playingTeam,
    role: myId === cluerId ? 'cluer' : null,
    timerEnd: null,
    currentWord: null,
    bonkFlash: false,
  });
});

// Review card updated
socket.on('review:updated', ({ index, points, scores }) => {
  useGameStore.setState((s) => {
    const reviewCards = [...s.reviewCards];
    if (reviewCards[index]) {
      reviewCards[index] = { ...reviewCards[index], points };
    }
    return { reviewCards, scores };
  });
});

// Round ended / game over
socket.on('round:ended', ({ phase, scores, round, roundHistory }) => {
  useGameStore.setState({
    phase,
    scores,
    round,
    roundHistory: roundHistory ?? [],
    timerEnd: null,
    role: null,
    currentWord: null,
    cluerId: null,
    cluerName: null,
    reviewCards: [],
  });
});

// Game reset
socket.on('game:reset', ({ room }) => {
  useGameStore.setState({
    ...initialState,
    connected: true,
    playerId: useGameStore.getState().playerId,
    playerName: useGameStore.getState().playerName,
    roomCode: room.code,
    hostId: room.hostId,
    players: room.players,
    settings: room.settings,
    teamNames: room.teamNames,
    phase: 'LOBBY',
  });
});
