---
name: game-dev-server
description: Use this skill to start a game's dev server on a custom port for local testing, manual testing with Chrome DevTools, or development. Trigger when the user asks to run a game locally, start a dev server, or make a game accessible on a specific port.
---

# Game Dev Server

Start a game's development server (backend + frontend) on custom ports for local testing.

## Quick Start

```bash
# Start adtaboo on port 5180
./scripts/dev-server.sh adtaboo 5180

# Start odes on its own default dev port (5177)
./scripts/dev-server.sh cave

# Start the landing page (client only, port 3000)
./scripts/dev-server.sh landing
```

Names: `adtaboo`, `charades`, `tworooms`, `interference`, `cave` (or `odes`), `yip-yap` (or `yipyap`), `decrypto`, `landing`. Each defaults to its own dev port (see the Commands section of the root `CLAUDE.md`). Adding a game is one line in the `APPS` list at the top of the script.

The script automatically:

- Finds a free port for the game server (backend)
- Starts the Vite client on the given port, or the game's own default port (frontend)
- Configures the client to proxy Socket.IO to the server
- Uses `/tmp/` for room/metrics data (avoids Docker volume conflicts)
- Cleans up both processes on Ctrl+C

## Manual Setup

If the script doesn't work or you need more control:

```bash
# Terminal 1: Server
cd games/adtaboo/server
PORT=4042 ROOMS_PATH=/tmp/adtaboo-rooms.json METRICS_PATH=/tmp/adtaboo-metrics.json npx tsx src/index.ts

# Terminal 2: Client (proxy to server port)
cd games/adtaboo/client
VITE_PORT=5180 ADTABOO_SERVER_PORT=4042 npx vite --port 5180 --strictPort
```

## Environment Variables

| Variable                 | Used by                     | Description              |
| ------------------------ | --------------------------- | ------------------------ |
| `PORT`                   | Server (`createGameServer`) | Backend listen port      |
| `ROOMS_PATH`             | Server (`JsonFileStore`)    | Room state file path     |
| `METRICS_PATH`           | Server (`JsonFileStore`)    | Metrics file path        |
| `VITE_PORT`              | Client (Vite)               | Frontend dev server port |
| `ADTABOO_SERVER_PORT`    | Adtaboo client              | Socket.IO proxy target   |
| `CAVE_SERVER_PORT`       | Odes client                 | Socket.IO proxy target   |
| `CHARADES_SERVER_PORT`   | Charades client             | `/api` proxy target      |
| `YIPYAP_SERVER_PORT`     | Yip Yap client              | Socket.IO proxy target   |
| `TWOROOMS_SERVER_PORT`   | Two Rooms client            | Socket.IO proxy target   |
| `INTERFERENCE_SERVER_PORT`       | Interference client                 | Socket.IO proxy target   |

## Port Conflicts

Docker Compose uses each game's server port (see the Deployment section of the root `CLAUDE.md`). If Docker is running, use different ports for dev servers.

Game client dev ports are 5173 to 5178, one per game, so two games can run at once. Common free ports: 4042-4049, 5179-5185.

## Testing with Chrome DevTools MCP

After starting the dev server, use the Chrome DevTools MCP tools to navigate to `http://localhost:<port>` and interact with the game. Use isolated browser contexts for multiple players:

```
new_page url=http://localhost:5177 isolatedContext=player1
new_page url=http://localhost:5177 isolatedContext=player2
```
