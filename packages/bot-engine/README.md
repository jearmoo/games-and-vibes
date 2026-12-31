# @games/bot-engine

NPC players for any game in this repo. Each bot is an ordinary Socket.IO client that joins through the server-core lobby protocol (`room:create`, `room:join`), so servers need no bot special casing. One person can fill a room with bots and test every role from a single browser tab.

## Fill a room while you play

1. Start the game as usual, for example `pnpm run dev:yip-yap`.
2. Open the client, create a room, note the 4 letter code.
3. In another terminal:

```bash
pnpm run bots -- --game yip-yap --room ABCD --count 4
```

Bots join as `Bot 1`, `Bot 2`, ... and act with human like delays (0.6s to 2.5s). Press Ctrl+C to remove them: every bot sends `room:leave`, waits a moment for it to reach the server, then disconnects. In the lobby or at game over they drop off the roster. Mid game the server soft removes them: they are marked removed and skipped like disconnected players, the server broadcasts `room:player-left`, and they are deleted when the next game starts or the room returns to the lobby. A second Ctrl+C exits at once without leaving.

Kicking a bot from the host's roster stops only that bot; the others keep playing. Once every bot is kicked the process exits 0. If another client takes over a bot's seat (`session:taken-over`, possible only with its session, or with its name while the bot is offline) the process exits 1.

A bot that loses its connection reconnects, rejoins its seat, and issues again whatever the game still needs from it, so an action dropped by the outage is not lost. Bot names must be unique in the room: the server refuses a join with the name of a connected player ("That name is taken") and treats it as a reconnect when that player is offline, so a second bots process in the same room needs `--name-prefix`.

Yip Yap bots play every role in fill mode too: after 20 to 60 seconds a bot that is not out claps (unless someone clapped first), picks random teammates and locks in (or guesses a random word if too few players are left to pick), guesses along with its team (all guessing bots pick the same word that is not their own), and taps Ready on the result screen. In solo mode the host bot also sets a 5 second guess timer and deals the first round; later rounds deal by the ready majority.

## Step mode

`--step` works for any game in fill mode. Each bot still runs `decide()` on every state change, but instead of emitting an action after its delay the bot hands it to a swarm wide queue, oldest first. Actions marked `auto: true` (setup such as joining a team) skip the queue and go out right away. Delays do not apply to held actions: they go out when released.

- `pnpm run bots:next` releases every held action, `pnpm run bots:next -- N` the oldest N. Released actions go out 40ms apart so the server sees them in the order they were held.
- Right before an action goes out it is revalidated: the bot re runs `decide()` on its latest state and drops the action as `[stale, dropped]` unless the fresh decision still has its key. After every state change, held actions that are no longer wanted leave the queue as `[dropped] ... (no longer needed)`. A dropped key can be decided again later. Actions without a key are never dropped this way.
- A bot that reconnects drops what it held and decides again from the fresh snapshot.
- Each line uses the action's `label`, or the event and payload when it has none.

How `bots:next` finds the session: the stepping process opens a control server on 127.0.0.1 (any free port, or `--control-port N`) and writes `<game>-<ROOM>.json` with that port and its pid under `os.tmpdir()/games-bot-engine-step/`. With one session running `bots:next` needs no arguments. With several it lists them and takes `--room CODE`. The file is removed when the process exits (Ctrl+C included), and `bots:next` cleans up files left by a process that died. A second stepping process for the same room is refused. The game server is not involved.

## Solo smoke runs

```bash
pnpm run bots -- --game yip-yap --solo --fast --seed 1
```

Bot 1 creates the room and acts as host (settings, start, next round), the other bots join, and the game runs until the strategy's `isGameOver(state)` is true. Exit code 0 on game over. Exit code 1 with a message on timeout (`--timeout`, seconds), on stall (no event for `--stall` seconds), or when a bot cannot join or loses its seat (kicked or taken over). Bots send `room:leave` when the run ends.

The server must already be running. Game servers resolve `@games/server-core` and `*-shared` through `dist`, so run `pnpm -r build` first on a fresh checkout.

## Flags

| Flag             | Default                   | Meaning                                                                                |
| ---------------- | ------------------------- | -------------------------------------------------------------------------------------- |
| `--game`         | required                  | strategy name from `src/strategies/index.ts`                                           |
| `--room`         | required unless `--solo`  | room code to fill                                                                      |
| `--solo`         | off                       | create a room and play a bots only game to the end                                     |
| `--count`        | 4                         | number of bots                                                                         |
| `--url`          | the game's local dev port | server url, see `src/game-server-ports.ts`                                             |
| `--fast`         | off                       | near zero delays                                                                       |
| `--seed`         | current time              | RNG seed, same seed gives the same choices                                             |
| `--timeout`      | 120                       | solo only, seconds before failing                                                      |
| `--stall`        | 20                        | solo only, seconds without any event before failing                                    |
| `--name-prefix`  | Bot                       | bot name prefix                                                                        |
| `--opt`          | none                      | strategy option `key=value`, repeatable. Strategies without options reject any `--opt` |
| `--step`         | off                       | fill only: hold every non auto action until `pnpm run bots:next` releases it           |
| `--control-port` | any free port             | step only: port of the 127.0.0.1 control server                                        |
| `--slow`         | 1                         | multiply every bot delay by this factor                                                |

## Writing a strategy for a new game

A strategy is one file in `src/strategies/` plus one factory line in `src/strategies/index.ts`. If the game is not yet in `src/game-server-ports.ts`, add its port there too.

```ts
interface BotStrategy<TState> {
  initialState(): TState;
  reduce(input: { state; event; payload; me }): TState; // every socket event this bot receives
  decide(input: { state; me; rng; mode; swarmSize }): BotAction[]; // called after each state change
  isGameOver(state: TState): boolean; // ends solo runs
}

interface BotAction {
  event: string;
  payload?: unknown;
  delayMs?: number; // optional think time, scaled down by --fast
  minDelayMs?: number; // real time floor for the delay, never scaled (waits out a server hold)
  key?: string; // decision key: a key this bot already scheduled is dropped
  revalidate?: boolean; // re-run decide() right before emitting, drop the action if its key is gone
  auto?: boolean; // setup step that step mode emits right away instead of holding
  label?: string; // what step mode prints, like `submit clue "river"`. Defaults to event and payload
}
```

Rules that keep strategies simple:

- `reduce` sees every event, lobby and game. Fold the room with `applyLobbyEvent` and handle your game events after it. Return the same state reference for events you ignore: the engine only calls `decide` when the reference changes.
- `decide` may run many times for the same state. Give every action a `key` built from what makes the decision unique (`start:${round}`, `clue:${turn}`), and the engine emits it once.
- Pick a single actor for shared decisions. In solo mode the host bot is a good choice: `room.hostId === me.playerId`.
- `mode` is `'fill'` when a human is in the room and `'solo'` when only bots are. Do host only actions in solo mode, the human is host in fill mode.
- Use `rng` for every random choice so `--seed` reproduces runs.
- Give every action a short `label` so step mode reads well, and mark lobby setup the user should not have to step through (team joins) `auto: true`.

Worked example, a game where the host starts and every player then submits one answer per round:

```ts
// src/strategies/quiz.ts
import type { RoomDTO } from '@games/server-core';
import { applyLobbyEvent } from '../lobby-state.js';
import type { BotStrategy } from '../strategy.js';

interface QuizState {
  room: RoomDTO | null;
  phase: 'lobby' | 'question' | 'over';
  round: number;
  options: string[];
}

export const quizStrategy: BotStrategy<QuizState> = {
  initialState: () => ({ room: null, phase: 'lobby', round: 0, options: [] }),

  reduce: ({ state, event, payload }) => {
    const room = applyLobbyEvent({ room: state.room, event, payload });
    const next = room === state.room ? state : { ...state, room };
    if (event === 'quiz:question') {
      const { round, options } = payload as { round: number; options: string[] };
      return { ...next, phase: 'question', round, options };
    }
    if (event === 'quiz:over') return { ...next, phase: 'over' };
    return next;
  },

  decide: ({ state, me, rng, mode, swarmSize }) => {
    const { room } = state;
    if (!room) return [];
    const isHost = room.hostId === me.playerId;
    if (state.phase === 'lobby' && mode === 'solo' && isHost && room.players.length >= swarmSize) {
      return [{ event: 'quiz:start', key: 'start' }];
    }
    if (state.phase === 'question') {
      return [{ event: 'quiz:answer', payload: { answer: rng.pick(state.options) }, key: `answer:${state.round}` }];
    }
    return [];
  },

  isGameOver: (state) => state.phase === 'over',
};
```

```ts
// src/strategies/index.ts
export const strategies: Record<string, StrategyFactory> = {
  'yip-yap': withoutOptions(yipYapStrategy),
  quiz: withoutOptions(quizStrategy),
};
```

A factory receives the `--opt key=value` pairs and is called once per run, so every bot of a run shares one strategy instance. Use `withoutOptions` when the strategy takes none. Use `revalidate: true` on actions with long delays that a phase change can make stale.

If the strategy imports constants or types from a game's shared package, add it to this package's `dependencies` as `"@games/<game>-shared": "workspace:*"` and run `pnpm install`.

## Using the engine from code

`runSolo` and `runBots` are exported for end to end tests:

```ts
import { yipYapStrategy, FAST_TIMING, runSolo } from '@games/bot-engine';

await runSolo({
  url,
  strategy: yipYapStrategy,
  count: 4,
  seed: 1,
  timing: FAST_TIMING,
  timeoutMs: 60_000,
  stallMs: 10_000,
});
```

`runBots({ url, strategy, count, mode, roomCode })` returns a swarm with `bots`, `roomCode`, `waitFor({ predicate, timeoutMs })` and `stop()`. `stop()` returns a promise: seated bots send `room:leave` and disconnect. `Bot.stop()` disconnects without leaving.
