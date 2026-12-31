import {
  YipYapEvent,
  YipYapPhase,
  type YipYapPlayerDTO,
  type YipYapRejoinGame,
  type YipYapRoomDTO,
  type FullReveal,
  type PrivateRoundState,
  type PublicRoundState,
  type ReadyUpdatedPayload,
  type RoundEndedPayload,
  type RoundStartedPayload,
  type RoundUpdatedPayload,
} from '@games/yip-yap-shared';
import { applyLobbyEvent, isRoomEntryEvent, type RoomEntryPayload } from '../lobby-state.js';
import type { BotAction, BotStrategy } from '../strategy.js';

/** Rounds a solo run plays before it counts as game over. More than one exercises the ready majority deal. */
export const YIP_YAP_SOLO_ROUNDS = 2;
/** Guess timer the solo host sets in lobby, to exercise settings:update and the timer expiry. */
export const YIP_YAP_SOLO_TIMER_SECONDS = 5;
/** Think time before a bot claps, in ms (scaled by timing). Every bot proposes one; the first to land wins. */
const CLAP_DELAY_MS = { solo: { min: 1_000, max: 6_000 }, fill: { min: 20_000, max: 60_000 } };

export interface YipYapBotState {
  room: YipYapRoomDTO | null;
  phase: YipYapPhase;
  round: PublicRoundState | null;
  secret: PrivateRoundState | null;
  reveal: FullReveal | null;
  readyIds: string[];
  /** Counted locally: roundStarted and roundEnded do not carry the room's roundsPlayed. */
  roundsStarted: number;
  roundsCompleted: number;
}

/** FNV-1a: a stable pseudo random order every bot computes the same way, so decide() stays repeatable. */
function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function shuffledBy<T>({ items, seed, keyOf }: { items: T[]; seed: string; keyOf: (item: T) => string }): T[] {
  return [...items].sort((a, b) => stableHash(`${seed}:${keyOf(a)}`) - stableHash(`${seed}:${keyOf(b)}`));
}

function withRoster({ state, players }: { state: YipYapBotState; players: YipYapPlayerDTO[] }) {
  return state.room ? { ...state.room, players } : state.room;
}

function reduceGameEvent({
  state,
  event,
  payload,
}: {
  state: YipYapBotState;
  event: string;
  payload: unknown;
}): YipYapBotState {
  if (event === 'room:rejoined' || event === 'room:mid-game-joined') {
    const { game } = payload as RoomEntryPayload & { game: YipYapRejoinGame | null };
    if (!game) return { ...state, phase: YipYapPhase.LOBBY, round: null, secret: null, reveal: null, readyIds: [] };
    return {
      ...state,
      phase: game.phase,
      round: game.public ?? null,
      secret: game.private ?? null,
      reveal: game.reveal ?? null,
      readyIds: game.readyIds ?? [],
    };
  }
  if (isRoomEntryEvent(event)) {
    const { room } = payload as RoomEntryPayload<YipYapRoomDTO>;
    return { ...state, phase: room.phase ?? YipYapPhase.LOBBY, roundsStarted: room.roundsPlayed };
  }
  switch (event) {
    case YipYapEvent.RoundStarted: {
      const started = payload as RoundStartedPayload;
      return {
        ...state,
        room: withRoster({ state, players: started.players }),
        phase: YipYapPhase.ROUND,
        round: started.public,
        secret: started.private,
        reveal: null,
        readyIds: [],
        roundsStarted: state.roundsStarted + 1,
      };
    }
    case YipYapEvent.RoundUpdated: {
      const updated = payload as RoundUpdatedPayload;
      return { ...state, room: withRoster({ state, players: updated.players }), round: updated.public };
    }
    case YipYapEvent.RoundEnded: {
      const ended = payload as RoundEndedPayload;
      return {
        ...state,
        room: withRoster({ state, players: ended.players }),
        phase: YipYapPhase.GAME_OVER,
        round: null,
        secret: null,
        reveal: ended.reveal,
        readyIds: [],
        roundsCompleted: state.roundsCompleted + 1,
      };
    }
    case YipYapEvent.ReadyUpdated:
      return { ...state, readyIds: (payload as ReadyUpdatedPayload).readyIds };
    case YipYapEvent.NewRound:
      return { ...state, phase: YipYapPhase.LOBBY, round: null, secret: null, reveal: null, readyIds: [] };
    default:
      return state;
  }
}

/** A bot in a round: clap now and then, pick teammates at random, lock in, and guess along with its team. */
function decideInRound({
  state,
  myId,
  delayMs,
}: {
  state: YipYapBotState;
  myId: string;
  delayMs: number;
}): BotAction[] {
  const { round, secret, room } = state;
  if (!round || !secret || !room) return [];
  const roundKey = state.roundsStarted;
  const out = round.outIds.includes(myId);

  if (round.guessing) {
    const { guessing } = round;
    if (guessing.team !== secret.team || out) return [];
    const myPick = guessing.picks[myId];
    // Every guessing bot ranks the words the same way, so they converge on one word and the guess resolves
    const word =
      myPick?.word ??
      shuffledBy({
        items: round.words.filter((w) => w !== secret.secretWord),
        seed: `${roundKey}`,
        keyOf: (w) => w,
      })[0];
    if (!myPick) {
      return [
        {
          event: YipYapEvent.PickWord,
          payload: { word },
          key: `pick:${roundKey}:${word}`,
          label: `pick "${word}"`,
        },
      ];
    }
    if (myPick.locked) return [];
    return [
      {
        event: YipYapEvent.LockGuess,
        payload: {},
        key: `lockGuess:${roundKey}:${word}`,
        label: `lock in "${word}"`,
      },
    ];
  }

  const clapIndex = round.claps.length;
  if (round.clap) {
    if (round.clap.clapperId !== myId) return [];
    const needed = round.claimSize - 1;
    const { selectedIds } = round.clap;
    if (selectedIds.length >= needed) {
      return [
        {
          event: YipYapEvent.LockClap,
          payload: {},
          key: `lockClap:${roundKey}:${clapIndex}`,
          label: 'lock in the clap',
        },
      ];
    }
    const candidates = shuffledBy({
      items: room.players.filter(
        (p) => p.inRound && p.id !== myId && !selectedIds.includes(p.id) && !round.outIds.includes(p.id),
      ),
      seed: `${myId}:${roundKey}:${clapIndex}`,
      keyOf: (p) => p.id,
    });
    if (selectedIds.length + candidates.length < needed) {
      // Too few players left to pick: the only move is naming the other team's word
      const [word] = shuffledBy({
        items: round.words.filter((w) => w !== secret.secretWord),
        seed: `${myId}:${roundKey}:${clapIndex}`,
        keyOf: (w) => w,
      });
      return [
        {
          event: YipYapEvent.ClapperGuessWord,
          payload: { word },
          key: `guessWord:${roundKey}:${clapIndex}`,
          label: `guess the word "${word}"`,
        },
      ];
    }
    const next = candidates[0];
    return [
      {
        event: YipYapEvent.ToggleTeammate,
        payload: { playerId: next.id },
        key: `toggle:${roundKey}:${clapIndex}:${next.id}`,
        label: `pick ${next.name}`,
      },
    ];
  }

  if (out) return [];
  // Every bot that is not out proposes a clap after a while; revalidate drops it if someone clapped first
  return [
    {
      event: YipYapEvent.Clap,
      payload: {},
      key: `clap:${roundKey}:${clapIndex}`,
      delayMs,
      revalidate: true,
      label: 'clap',
    },
  ];
}

/** Bots play every role in both modes. Only the solo host bot sets up the lobby and deals the first round. */
export const yipYapStrategy: BotStrategy<YipYapBotState> = {
  initialState: () => ({
    room: null,
    phase: YipYapPhase.LOBBY,
    round: null,
    secret: null,
    reveal: null,
    readyIds: [],
    roundsStarted: 0,
    roundsCompleted: 0,
  }),

  reduce: ({ state, event, payload }) => {
    const room = applyLobbyEvent({ room: state.room, event, payload });
    const next = room === state.room ? state : { ...state, room };
    return reduceGameEvent({ state: next, event, payload });
  },

  decide: ({ state, me, rng, mode, swarmSize }): BotAction[] => {
    const { room } = state;
    if (!room) return [];
    if (mode === 'solo' && yipYapStrategy.isGameOver(state)) return [];

    if (state.phase === YipYapPhase.LOBBY) {
      if (mode !== 'solo' || room.hostId !== me.playerId) return [];
      if (room.settings.timerSeconds !== YIP_YAP_SOLO_TIMER_SECONDS) {
        return [
          {
            event: YipYapEvent.UpdateSettings,
            payload: { timerSeconds: YIP_YAP_SOLO_TIMER_SECONDS },
            key: 'settings',
            label: `set the guess timer to ${YIP_YAP_SOLO_TIMER_SECONDS}s`,
          },
        ];
      }
      const connected = room.players.filter((p) => p.connected).length;
      if (connected < swarmSize) return [];
      return [
        {
          event: YipYapEvent.StartRound,
          payload: {},
          key: `start:${state.roundsStarted}`,
          label: 'start the round',
        },
      ];
    }

    if (state.phase === YipYapPhase.ROUND) {
      const range = CLAP_DELAY_MS[mode];
      return decideInRound({ state, myId: me.playerId, delayMs: rng.int(range) });
    }

    if (state.readyIds.includes(me.playerId)) return [];
    return [
      {
        event: YipYapEvent.SetReady,
        payload: { ready: true },
        key: `ready:${state.roundsCompleted}`,
        label: 'ready for the next round',
      },
    ];
  },

  isGameOver: (state) => state.roundsCompleted >= YIP_YAP_SOLO_ROUNDS,
};
