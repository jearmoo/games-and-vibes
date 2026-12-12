import { socket } from './socket';
import { useGameStore, initialState, SESSION_KEY } from './store';

/** Leave for good: the server ends the turn or repicks the cluer if needed, and this phone goes home. */
export function leaveRoom() {
  socket.emit('room:leave');
  // Keep the live connection flag, or the app would wait on a connect event that never comes
  useGameStore.setState((s) => ({ ...initialState, connected: s.connected, playerName: s.playerName }));
  localStorage.removeItem(SESSION_KEY);
  window.history.replaceState(null, '', '/');
}
