# @games/bot-engine

NPC players for any game in this repo. Each bot is an ordinary Socket.IO client that joins through the server-core lobby protocol (`room:create`, `room:join`), so servers need no bot special casing. One person can fill a room with bots and test every role from a single browser tab.

## Interference: see every screen from one browser tab

### Step mode: bots move only when you say so

Set up the room as in steps 1 to 3 under [Fill mode](#fill-mode) (timers off, in Teams join your team first), then start the bots with `--step`:

```bash
pnpm run bots -- --game interference --room ABCD --count 3 --step
```

Then, from any terminal, every time you want the bots to make their next move:

```bash
pnpm run bots:next          # every bot does its next action
pnpm run bots:next -- 1     # only the oldest held action
```

Bots join and pick teams on their own, then hold everything else. Each held action prints as it comes up, followed by a status line:

```text
[held] Bot 1: submit clue "big"
[held] Bot 2: submit clue "quiet"
[held] Bot 3: submit clue "small"
[step] 3 held: Bot 1 submit clue "big", Bot 2 submit clue "quiet", Bot 3 submit clue "small". Release with ...
```

`bots:next` prints what it released (`[released] Bot 1: submit clue "big"`), then what the bots hold next. When nothing is held it prints `nothing pending: the game is waiting on you`. In the bots terminal itself, Enter releases everything and a number then Enter releases that many.

Every bot's vote to lock in or go to the next round is held too, with no waiting delay, and labelled `(or vote yourself in the browser)` when you have a vote. Once half have voted the held votes are dropped (`[dropped] Bot 1: vote to lock in round 2 ... (no longer needed)`). See [Step mode](#step-mode) for how it works.

Prefer the bots moving on their own, only slower? Add `--slow 3` to a normal run to triple every bot delay.

### Fill mode

Bots in Interference do not try to play well. They only put in input wherever the game waits on someone other than you: clues, opponent skips, guesses and team joins happen within a couple of seconds. Toggling clues is left to you. Lock in and next round need half of the voters: bots vote right after you do, or when you are not in the way (for example you are the guesser), or after a generous wait: 20s in REVIEW whenever you are in the round and can toggle clues, even as an opponent who cannot lock in, and 12s on the result screen.

1. `pnpm run dev:interference`, open http://localhost:5179 and create a room. You are host and first in join order.
2. In the lobby turn both timers off, so nothing moves on without you.
3. Pick a mode below, then add bots from a second terminal with the room code and press start.

**Together** (rounds 2):

```bash
pnpm run bots -- --game interference --room ABCD --count 3
```

The guessing order is random. As the guesser: watch the waiting screen during REVIEW, then guess. As a clue giver: submit a clue, see the bots' clues in REVIEW (duplicates arrive pre cancelled), toggle, lock in.

**Teams, 2 teams** (turns per team 2). Join the first team yourself before adding bots, so bots balance around you:

```bash
pnpm run bots -- --game interference --room ABCD --count 3
```

The order is random. As the guesser: guess. As an opponent: the other team guesses, your clue is optional (submit or skip) and you have no vote to lock in, so the bots do it. As a clue giver on the guessing team: your clue is required and you vote to lock in.

**Teams, 3 teams** (turns per team 2). Join the first team yourself, then:

```bash
pnpm run bots -- --game interference --room ABCD --count 5
```

Round 1 guesser, rounds 2 and 3 opponent (two different guessing teams), round 4 clue giver on the guessing team.

**Solo** (turns each 1, destructive clue givers Auto). Needs at least 4 players:

```bash
pnpm run bots -- --game interference --room ABCD --count 4
```

Clue givers review together as in Together mode (every bot giver votes to lock in), and every manual cancel or restore shows who made it. As a clue giver hold the card to see the word and whether you are constructive (green) or destructive (red). Destructive bots copy the shared clue half the time (so it cancels) and plant a decoy otherwise; bot guessers guess the first surviving clue, or the fixed word `static` when none survived.

Rematch: at GAME_OVER change settings and start again. If you reloaded your tab and the server moved host to a bot, that bot hands host straight back to you (the earliest joined connected human), also in `--step` without waiting for `bots:next`. Bots stay seated and join teams if you switch to Teams. Shorter bot waits: add `--opt reviewDelay=5 --opt resultDelay=3`.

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

## Interference options and smoke

`--opt` keys for Interference. The first six only matter in `--solo`, where the host bot applies them as room settings:

| Option        | Default  | Meaning                                                                                              |
| ------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| `mode`        | together | `together`, `teams` or `solo`                                                                        |
| `teams`       | 2        | team count, 2 to 6                                                                                   |
| `rounds`      | 2        | rounds (TOGETHER), turns per team (TEAMS) and turns each (SOLO, capped at 5), 1 to 10                |
| `destructive` | 0        | SOLO destructive clue givers per round, 0 = Auto (ceil(clue givers / 3)), else 1 to 5                |
| `clueTimer`   | 15       | clue timer seconds, 0 = off                                                                          |
| `guessTimer`  | 10       | guess timer seconds, 0 = off                                                                         |
| `reviewDelay` | 20       | fill: seconds before bots vote to lock in while you can toggle or vote (not used in `--step`)        |
| `resultDelay` | 12       | fill: seconds before a bot advances the result screen while you are connected (not used in `--step`) |

```bash
pnpm run bots -- --game interference --solo --fast --count 6 --opt mode=teams --opt teams=3
pnpm run bots -- --game interference --solo --fast --count 6 --opt mode=solo
pnpm run smoke:interference
```

Two different "solo" words: `--solo` is the swarm run mode (a bots only game to the end), `--opt mode=solo` is Interference's Solo game mode. They combine, as in the second line above.

`pnpm run smoke:interference` builds the Interference server and its workspace dependencies, starts it on a free port with temp `ROOMS_PATH` and `METRICS_PATH`, waits for `/api/health`, then runs:

- a scripted scoring check (`src/smoke/interference-scripted-scoring.ts`): hand driven sockets play one TOGETHER round with a correct guess (then flip the verdict to wrong and back, checking the score each time) and a 3 team TEAMS game with a wrong guess, a correct guess and another wrong guess. It asserts REQ-8 scores, duplicate pre cancellation, a toggle, that opponents cannot lock in, and that the guesser socket receives neither the word nor any clue text before lock in. The script reads the word from a clue giver's own view and hands it to the scripted guesser, so the correct guess path needs no server help. Then a 5 player SOLO game (Auto destructive clue givers, 1 turn each) plays correct, wrong, correct, wrong, and wrong with one destructive clue giver sending no clue (that round ends on a 15 s clue timer). Per round it asserts exactly the dealt destructive clue givers see `isDestructive: true`, nobody else receives a role or `destructiveIds` before ROUND_RESULT, the guesser's clues carry only `text` and `cancelled`, CLUING goes to REVIEW with duplicates cancelled, the guesser sees only the clue count there, a destructive clue giver's cancel and restore show their name to givers and never to the guesser, a giver locks in, and the exact SOLO points. A last SOLO game drops a clue giver (the game shrinks, no ghost turn) and then a guesser in GUESSING (the game waits for them, and the 10 s guess timer ends the round as a TIMEOUT where nobody scores). The script waits out the 3 s result hold before every Next, since the server ignores an earlier one.
- solo bot games for TOGETHER (4 bots), TEAMS with 2 teams (4 bots), TEAMS with 3 teams (6 bots), SOLO (5 bots, 1 turn each) and SOLO (7 bots, 2 turns each), each asserted to reach GAME_OVER. The SOLO games also assert a REVIEW, the destructive count per round, every round's points against `SOLO_POINTS`, final standings equal to the summed points, equal guessing turns and the winners. Timers are off, so only bots move the game and a bot that stops acting trips the stall check.

It prints a summary table, stops the server, and exits 1 on any failure (keeping the server log). You do not need a server running first.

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
  interference: (options) => createInterferenceStrategy(parseInterferenceOptions(options)) as BotStrategy<unknown>,
  quiz: withoutOptions(quizStrategy),
};
```

A factory receives the `--opt key=value` pairs and is called once per run, so every bot of a run shares one strategy instance. Use `withoutOptions` when the strategy takes none. Use `revalidate: true` on actions with long delays that a phase change can make stale (Interference's fill mode lock in and advance).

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
