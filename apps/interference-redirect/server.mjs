// Interference moved off jerpi. Sends every request for interference.jerpi.org to its new home.
import { createServer } from 'node:http';

const TARGET = 'https://arpitr.com/interference';

const server = createServer((_req, res) => {
  // 302, not 301: browsers cache a 301 for good, which would make this hard to undo.
  res.writeHead(302, { Location: TARGET, 'Cache-Control': 'no-store' }).end();
});

server.listen(Number(process.env.PORT ?? 4100));

process.on('SIGTERM', () => process.exit(0));
