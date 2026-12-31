import {
  YipYapEvent,
  YipYapPhase,
  type YipYapPlayerDTO,
  type YipYapRoomDTO,
  type PublicRoundState,
} from '@games/yip-yap-shared';
import { describe, expect, it } from 'vitest';
import type { Rng } from '../rng.js';
import type { BotIdentity, BotMode } from '../strategy.js';
import { YIP_YAP_SOLO_TIMER_SECONDS, yipYapStrategy, type YipYapBotState } from './yip-yap.js';

const ROOM_CODE = 'CAST';
const WORDS = Array.from({ length: 18 }, (_, i) => `word${i}`);

const rng: Rng = { next: () => 0, int: ({ min }) => min, chance: () => false, pick: (items) => items[0] };

function me(playerId: string): BotIdentity {
  return { playerId, index: 0, name: playerId, roomCode: ROOM_CODE };
}

function player(id: string): YipYapPlayerDTO {
  return { id, name: id, connected: true, points: 0, inRound: true };
}

const players = ['a1', 'a2', 'b1', 'b2'].map(player);

function room(overrides: Partial<YipYapRoomDTO> = {}): YipYapRoomDTO {
  return {
    code: ROOM_CODE,
    hostId: 'a1',
    players,
    settings: { timerSeconds: YIP_YAP_SOLO_TIMER_SECONDS, claimSize: null, claimSizeHeadCount: null },
    phase: YipYapPhase.LOBBY,
    round: null,
    reveal: null,
    readyIds: [],
    roundsPlayed: 0,
    ...overrides,
  };
}

function publicRound(overrides: Partial<PublicRoundState> = {}): PublicRoundState {
  return {
    phase: YipYapPhase.ROUND,
    words: WORDS,
    claimSize: 2,
    claps: [],
    outIds: [],
    clap: null,
    guessing: null,
    ...overrides,
  };
}

/** Seats `id` and deals it into a round on team 1 with word0. */
function dealt({ id, round }: { id: string; round: PublicRoundState }): YipYapBotState {
  const s = yipYapStrategy;
  const joined = s.reduce({
    state: s.initialState(),
    event: 'room:joined',
    payload: { roomCode: ROOM_CODE, playerId: id, room: room() },
    me: me(id),
  });
  return s.reduce({
    state: joined,
    event: YipYapEvent.RoundStarted,
    payload: { public: round, private: { team: 1, secretWord: 'word0' }, players, roundsPlayed: 1 },
    me: me(id),
  });
}

function decide({ state, id, mode = 'solo' }: { state: YipYapBotState; id: string; mode?: BotMode }) {
  return yipYapStrategy.decide({ state, me: me(id), rng, mode, swarmSize: 4 });
}

describe('yipYapStrategy', () => {
  it('the solo host sets the timer, then deals once everyone is connected', () => {
    const s = yipYapStrategy;
    const state = s.reduce({
      state: s.initialState(),
      event: 'room:created',
      payload: {
        roomCode: ROOM_CODE,
        playerId: 'a1',
        room: room({ settings: { ...room().settings, timerSeconds: 60 } }),
      },
      me: me('a1'),
    });
    expect(decide({ state, id: 'a1' }).map((a) => a.event)).toEqual([YipYapEvent.UpdateSettings]);
    const ready = { ...state, room: room() };
    expect(decide({ state: ready, id: 'a1' }).map((a) => a.event)).toEqual([YipYapEvent.StartRound]);
    expect(decide({ state: ready, id: 'a2' })).toEqual([]);
    expect(decide({ state: ready, id: 'a1', mode: 'fill' })).toEqual([]);
  });

  it('proposes a revalidated clap while no clap is open and it is not out', () => {
    const [action] = decide({ state: dealt({ id: 'a2', round: publicRound() }), id: 'a2' });
    expect(action).toMatchObject({ event: YipYapEvent.Clap, revalidate: true, key: 'clap:1:0' });
    const out = dealt({ id: 'a2', round: publicRound({ outIds: ['a2'] }) });
    expect(decide({ state: out, id: 'a2' })).toEqual([]);
    const someoneElse = dealt({ id: 'a2', round: publicRound({ clap: { clapperId: 'b1', selectedIds: [] } }) });
    expect(decide({ state: someoneElse, id: 'a2' })).toEqual([]);
  });

  it('as the clapper never picks a player who is out', () => {
    const round = publicRound({ outIds: ['a2', 'b1'], clap: { clapperId: 'a1', selectedIds: [] } });
    const [toggle] = decide({ state: dealt({ id: 'a1', round }), id: 'a1' });
    expect(toggle).toMatchObject({ event: YipYapEvent.ToggleTeammate, payload: { playerId: 'b2' } });
  });

  it('as the clapper guesses a word that is not its own when too few players are left to pick', () => {
    const round = publicRound({ outIds: ['a2', 'b1', 'b2'], clap: { clapperId: 'a1', selectedIds: [] } });
    const [guess] = decide({ state: dealt({ id: 'a1', round }), id: 'a1' });
    expect(guess.event).toBe(YipYapEvent.ClapperGuessWord);
    const { word } = guess.payload as { word: string };
    expect(WORDS).toContain(word);
    expect(word).not.toBe('word0');
  });

  it('as the clapper picks a teammate it has not picked, then locks in', () => {
    const picking = dealt({ id: 'a1', round: publicRound({ clap: { clapperId: 'a1', selectedIds: [] } }) });
    const [toggle] = decide({ state: picking, id: 'a1' });
    expect(toggle.event).toBe(YipYapEvent.ToggleTeammate);
    const target = (toggle.payload as { playerId: string }).playerId;
    expect(['a2', 'b1', 'b2']).toContain(target);
    const full = dealt({ id: 'a1', round: publicRound({ clap: { clapperId: 'a1', selectedIds: [target] } }) });
    expect(decide({ state: full, id: 'a1' }).map((a) => a.event)).toEqual([YipYapEvent.LockClap]);
  });

  it('on the guessing team picks a word that is not its own, then locks it in; teammates pick the same word', () => {
    const guessing = {
      clapperId: 'b1',
      namedIds: ['b2'],
      team: 1 as const,
      teamWord: 'word0',
      startedAt: 0,
      timerSeconds: 5,
      eligibleCount: 2,
      picks: {},
    };
    const [pick] = decide({ state: dealt({ id: 'a1', round: publicRound({ guessing }) }), id: 'a1' });
    const [teammatePick] = decide({ state: dealt({ id: 'a2', round: publicRound({ guessing }) }), id: 'a2' });
    expect(pick.event).toBe(YipYapEvent.PickWord);
    const word = (pick.payload as { word: string }).word;
    expect(word).not.toBe('word0');
    expect(teammatePick.payload).toEqual({ word });

    const picked = publicRound({ guessing: { ...guessing, picks: { a1: { word, locked: false } } } });
    expect(decide({ state: dealt({ id: 'a1', round: picked }), id: 'a1' }).map((a) => a.event)).toEqual([
      YipYapEvent.LockGuess,
    ]);
    const otherTeam = publicRound({ guessing: { ...guessing, team: 2 } });
    expect(decide({ state: dealt({ id: 'a1', round: otherTeam }), id: 'a1' })).toEqual([]);
  });

  it('readies up on the result screen, once', () => {
    const state = yipYapStrategy.reduce({
      state: dealt({ id: 'a1', round: publicRound() }),
      event: YipYapEvent.RoundEnded,
      payload: { reveal: null, players },
      me: me('a1'),
    });
    expect(decide({ state, id: 'a1', mode: 'fill' })).toMatchObject([
      { event: YipYapEvent.SetReady, payload: { ready: true } },
    ]);
    const readied = yipYapStrategy.reduce({
      state,
      event: YipYapEvent.ReadyUpdated,
      payload: { readyIds: ['a1'] },
      me: me('a1'),
    });
    expect(decide({ state: readied, id: 'a1', mode: 'fill' })).toEqual([]);
  });

  it('restores its round from a rejoin snapshot', () => {
    const round = publicRound({ clap: { clapperId: 'a1', selectedIds: ['b2'] } });
    const state = yipYapStrategy.reduce({
      state: yipYapStrategy.initialState(),
      event: 'room:rejoined',
      payload: {
        roomCode: ROOM_CODE,
        playerId: 'a1',
        room: room({ phase: YipYapPhase.ROUND, round }),
        game: { phase: YipYapPhase.ROUND, public: round, private: { team: 1, secretWord: 'word0' } },
      },
      me: me('a1'),
    });
    expect(state.round).toEqual(round);
    expect(decide({ state, id: 'a1' }).map((a) => a.event)).toEqual([YipYapEvent.LockClap]);
  });
});
