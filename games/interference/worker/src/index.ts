export { GameServerObject } from './game-server-object.js';

const BASE_PATH = '/interference';
const ROOM_LINK = /^\/interference\/[A-Za-z0-9]{4}$/;

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === `${BASE_PATH}/socket.io/` || pathname === `${BASE_PATH}/api/health`) {
      // One object is the whole game server, like the single Node process: every room lives in its memory.
      return env.GAME_SERVER.getByName('server').fetch(request);
    }

    // The route pattern is arpitr.com/interference*, which also matches paths like /interference2.
    if (pathname !== BASE_PATH && !pathname.startsWith(`${BASE_PATH}/`)) {
      return new Response('Not found', { status: 404 });
    }
    if (pathname === BASE_PATH || ROOM_LINK.test(pathname)) url.pathname = `${BASE_PATH}/`;
    return env.ASSETS.fetch(new Request(url, request));
  },
} satisfies ExportedHandler<Env>;
