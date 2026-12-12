import type { Socket } from 'socket.io-client';
import { createSocket } from '@games/client-core';
import type { InterferenceClientToServerEvents, InterferenceServerToClientEvents } from '@games/interference-shared';
import { RECONNECT_TIMEOUT_MS, SESSION_KEY } from './constants';

const created = createSocket({ sessionKey: SESSION_KEY, reconnectTimeoutMs: RECONNECT_TIMEOUT_MS });

export type InterferenceSocket = Socket<InterferenceServerToClientEvents, InterferenceClientToServerEvents>;

export const socket = created.socket as InterferenceSocket;
export const autoReconnecting = created.autoReconnecting;
export const reconnectExpired = created.reconnectExpired;

export function clearAutoReconnecting() {
  autoReconnecting.current = false;
}
