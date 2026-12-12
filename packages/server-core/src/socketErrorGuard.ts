import type { Socket } from 'socket.io';

type SocketHandler = (...args: unknown[]) => unknown;

/**
 * Wraps socket.on so every handler registered afterwards runs inside try/catch, and a returned promise that rejects
 * is caught too. A malformed payload then costs that one event instead of reaching uncaughtException and exiting.
 */
export function guardSocketHandlers({
  socket,
  onError,
}: {
  socket: Socket;
  onError: (failure: { event: string; error: unknown }) => void;
}): void {
  const on = socket.on.bind(socket);
  socket.on = ((event: string, handler: SocketHandler) =>
    on(event, (...args: unknown[]) => {
      try {
        const result = handler(...args);
        if (result instanceof Promise) result.catch((error: unknown) => onError({ event, error }));
      } catch (error) {
        onError({ event, error });
      }
    })) as Socket['on'];
}
