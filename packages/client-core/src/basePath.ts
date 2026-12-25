/** Where the game is served: '/' on its own subdomain, or a path like '/interference/' (vite's `base`). Always ends in '/'. */
const BASE_PATH = (import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL;

export const SOCKET_PATH = `${BASE_PATH}socket.io`;

export function homePath(): string {
  return BASE_PATH;
}

export function roomPath(roomCode: string): string {
  return `${BASE_PATH}${roomCode}`;
}

export function roomUrl(roomCode: string): string {
  return `${window.location.origin}${roomPath(roomCode)}`;
}

/** The room code in the address bar, or null when the page is not a room link. */
export function roomCodeFromUrl(): string | null {
  const { pathname } = window.location;
  if (!pathname.startsWith(BASE_PATH)) return null;
  const code = pathname.slice(BASE_PATH.length);
  return /^[A-Za-z0-9]{4}$/.test(code) ? code.toUpperCase() : null;
}
