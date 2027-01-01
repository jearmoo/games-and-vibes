# Games & Vibes

A multiplayer party game platform — real-time browser games you play with friends. Built as a pnpm monorepo with shared infrastructure so new games can be added quickly.

## Games

- **[Adversarial Taboo](games/adtaboo/)** — Teams give clues while the opposing team chooses the forbidden words. Live at [adtaboo.jerpi.org](https://adtaboo.jerpi.org).
- **[Charades](games/charades/)** — Act it out without saying a word. Live at [charades.jerpi.org](https://charades.jerpi.org).
- **[Odes for Cave Men](games/odes-for-cave-men/)** — Explain big ideas with only small words. Live at [odes.jerpi.org](https://odes.jerpi.org).
- **[Yip Yap](games/yip-yap/)** — Two secret teams. One betrayal away. Live at [yipyap.jerpi.org](https://yipyap.jerpi.org).
- **[Decrypto](games/decrypto/)** — Transmit clues and intercept the other team's code. Live at [decrypto.jerpi.org](https://decrypto.jerpi.org).
- **[Interference](games/interference/)** — Guess the secret word from one word clues, where matching clues cancel out. Live at [arpitr.com/interference](https://arpitr.com/interference).

## Tech Stack

- **Frontend**: React 18 + Vite + Zustand + Tailwind CSS
- **Backend**: Node.js + Express + Socket.IO
- **Language**: TypeScript (strict mode)
- **Monorepo**: pnpm workspaces
- **Deployment**: Docker Compose + Cloudflare Tunnel

## Project Structure

```
packages/
  server-core/     # Base types + room infrastructure: BaseRoom, RoomManager, socket handlers
  client-core/     # React utilities: socket factory, session store, Tailwind preset
  test-utils/      # TestRoom, MockStore, MockSocket for unit tests

games/
  adtaboo/              # Adversarial Taboo (server + client + shared)
  charades/             # Charades (server + client)
  odes-for-cave-men/    # Odes for Cave Men (server + client + shared)
  yip-yap/              # Yip Yap (server + client + shared)
  decrypto/             # Decrypto (server + client + shared)
  interference/         # Interference (server + client + shared + Cloudflare worker)

apps/
  landing/                # games.jerpi.org hub page
  interference-redirect/  # Sends interference.jerpi.org to arpitr.com/interference
```

## Getting Started

**Prerequisites**: Node.js 20+, pnpm

```bash
pnpm install          # Install all workspace dependencies
pnpm run dev:adtaboo  # Run Adtaboo server + client
pnpm run dev:charades # Run Charades server + client
pnpm run dev:cave     # Run Odes for Cave Men server + client
pnpm run dev:yip-yap  # Run Yip Yap server + client
pnpm run dev:decrypto # Run Decrypto server + client
pnpm run dev:interference # Run Interference server + client
pnpm run dev:landing  # Run landing page
```

Ports for every game: see the Commands and Deployment sections of [`CLAUDE.md`](CLAUDE.md).

## Scripts

| Command                 | Description                                                        |
| ----------------------- | ------------------------------------------------------------------ |
| `pnpm install`          | Install all workspace dependencies                                 |
| `pnpm -r build`         | Build all packages (server-core -> games -> apps)                  |
| `pnpm -r test`          | Run all unit tests (`pnpm run test:e2e` runs the Playwright suite) |
| `pnpm run lint`         | ESLint across all packages                                         |
| `pnpm run typecheck`    | TypeScript type checking                                           |
| `pnpm run format`       | Auto-format with Prettier                                          |
| `pnpm run format:check` | Check formatting without writing                                   |

## Deployment

Docker Compose at the repo root with per-game containers. Cloudflare Tunnel routes subdomains to localhost ports.

```bash
docker compose up -d --build
```

Ports and subdomains: see the Deployment section of the root `CLAUDE.md` (bot ports live in `packages/bot-engine/src/game-server-ports.ts`).

## Environment Variables

Configure via `.env` file (see `.env.example`):

| Variable            | Required | Purpose                                                        |
| ------------------- | -------- | -------------------------------------------------------------- |
| `METRICS_TOKEN`     | Yes      | Bearer token for `/api/metrics` endpoint                       |
| `GA_MEASUREMENT_ID` | No       | Google Analytics measurement ID (build-time)                   |
| `GIT_COMMIT`        | No       | Git commit hash injected at build time (defaults to `unknown`) |

## Adding a Game

1. Define game types in `games/<game>/shared/` extending base types from `server-core`
2. Create `<Game>Room extends BaseRoom<GamePlayer>` in `games/<game>/server/`
3. Add game-specific socket handlers
4. Build client with Zustand store + phase-based routing in `games/<game>/client/`
5. Add Dockerfile, docker-compose entry, and cloudflared ingress rule
