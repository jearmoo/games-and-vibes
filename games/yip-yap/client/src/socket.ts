import { createSocket } from '@games/client-core';
import { SESSION_KEY } from './constants';

const { socket, autoReconnecting, onReconnectExpired } = createSocket({
  sessionKey: SESSION_KEY,
  reconnectTimeoutMs: 130_000,
});

export { socket, autoReconnecting, onReconnectExpired };
export function clearAutoReconnecting() {
  autoReconnecting.current = false;
}
