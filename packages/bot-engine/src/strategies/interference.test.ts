import {
  ClueState,
  DEFAULT_SETTINGS,
  InterferenceEvent,
  InterferenceMode,
  InterferencePhase,
  InterferenceRole,
  RESULT_HOLD_MS,
  validateClue,
  type InterferenceGameView,
  type InterferencePlayerDTO,
  type InterferenceRoomDTO,
  type ParticipantStatus,
} from '@games/interference-shared';
import { describe, expect, it } from 'vitest';
import { ActionScheduler, FAST_TIMING } from '../action-scheduler.js';
import { createRng, type Rng } from '../rng.js';
import type { BotIdentity, BotMode, BotStrategy } from '../strategy.js';
import {
  INTERFERENCE_CLUE_POOL,
  NO_CLUE_GUESS,
  chooseClue,
  createInterferenceStrategy,
  lockInEligible,
  parseInterferenceOptions,
  planTeams,
  type InterferenceBotOptions,
  type InterferenceBotState,
} from './interference.js';

const ROOM_CODE = 'INTERFERENCE';

/** chance() always returns `hit`, pick() always the first item. */
function fixedRng(hit: boolean): Rng {
  return { next: () => 0, int: ({ min }) => min, chance: () => hit, pick: (items) => items[0] };
}

function identity({ playerId, index }: { playerId: string; index: number }): BotIdentity {
  return { playerId, index, name: `Bot ${index + 1}`, roomCode: ROOM_CODE };
}

function player({ id, team = null, connected = true }: { id: string; team?: number | null; connected?: boolean }) {
  return { id, name: id, connected, team } satisfies InterferencePlayerDTO;
}

function room({
  players,
  hostId = players[0].id,
  mode = InterferenceMode.TOGETHER,
  teamCount = 2,
}: {
  players: InterferencePlayerDTO[];
  hostId?: string;
  mode?: InterferenceMode;
  teamCount?: number;
}): InterferenceRoomDTO {
  return {
    code: ROOM_CODE,
    hostId,
    players,
    settings: { ...DEFAULT_SETTINGS, mode, teamCount, categories: ['animals'] },
    phase: InterferencePhase.LOBBY,
    categories: [{ id: 'animals', label: 'Animals', count: 30 }],
  };
}

function participant(overrides: Partial<ParticipantStatus> & { playerId: string }): ParticipantStatus {
  return {
    name: overrides.playerId,
    team: null,
    required: true,
    clueState: ClueState.PENDING,
    connected: true,
    ...overrides,
  };
}

function view(overrides: Partial<InterferenceGameView>): InterferenceGameView {
  return {
    phase: InterferencePhase.CLUING,
    mode: InterferenceMode.TOGETHER,
    teamCount: 2,
    roundNumber: 1,
    totalRounds: 2,
    isLastRound: false,
    myRole: InterferenceRole.CLUE_GIVER,
    guesserId: 'g',
    guesserName: 'g',
    guesserTeam: null,
    timerEnd: null,
    timerSeconds: null,
    scores: [0],
    isDestructive: false,
    destructiveCount: 0,
    standings: [],
    secretWord: 'tiger',
    participants: [participant({ playerId: 'a' }), participant({ playerId: 'b' })],
    myClue: null,
    myClueState: ClueState.PENDING,
    clues: null,
    clueCount: 0,
    canToggle: false,
    canLockIn: false,
    stepVote: null,
    canGuess: false,
    canRegrade: false,
    result: null,
    final: null,
    ...overrides,
  };
}

interface Harness {
  strategy: BotStrategy<InterferenceBotState>;
  /** Folds a room snapshot plus an optional game view into a bot's state, as the engine would. */
  seat(input: { me: BotIdentity; room: InterferenceRoomDTO; game?: InterferenceGameView }): InterferenceBotState;
  decide(input: {
    me: BotIdentity;
    state: InterferenceBotState;
    rng?: Rng;
    mode?: BotMode;
    swarmSize?: number;
  }): ReturnType<BotStrategy<InterferenceBotState>['decide']>;
}

function harness(options: Partial<InterferenceBotOptions> = {}): Harness {
  const strategy = createInterferenceStrategy(options);
  return {
    strategy,
    seat: ({ me, room: dto, game }) => {
      const joined = strategy.reduce({
        state: strategy.initialState(),
        event: 'room:joined',
        payload: { roomCode: ROOM_CODE, playerId: me.playerId, room: dto },
        me,
      });
      if (!game) return joined;
      return strategy.reduce({ state: joined, event: InterferenceEvent.GameState, payload: game, me });
    },
    decide: ({ me, state, rng = fixedRng(false), mode = 'solo', swarmSize = 4 }) =>
      strategy.decide({ state, me, rng, mode, swarmSize }),
  };
}

const A = identity({ playerId: 'a', index: 0 });
const B = identity({ playerId: 'b', index: 1 });
const G = identity({ playerId: 'g', index: 2 });

describe('interference strategy: reduce', () => {
  it('tracks the room, the latest view, team updates and resets', () => {
    const { strategy, seat } = harness();
    const players = [player({ id: 'a' }), player({ id: 'b' })];
    const seated = seat({ me: A, room: room({ players }) });
    expect(seated.view).toBeNull();

    const teamed = strategy.reduce({
      state: seated,
      event: InterferenceEvent.TeamUpdated,
      payload: { players: [player({ id: 'a', team: 1 }), player({ id: 'b', team: 0 })] },
      me: A,
    });
    expect(teamed.room?.players.map((p) => p.team)).toEqual([1, 0]);

    const playing = strategy.reduce({ state: teamed, event: InterferenceEvent.GameState, payload: view({}), me: A });
    expect(playing.view?.phase).toBe(InterferencePhase.CLUING);

    const reset = strategy.reduce({
      state: playing,
      event: InterferenceEvent.GameReset,
      payload: { room: room({ players }) },
      me: A,
    });
    expect(reset.view).toBeNull();
    expect(strategy.reduce({ state: reset, event: 'unrelated', payload: {}, me: A })).toBe(reset);
  });

  it('restores the view from room:rejoined', () => {
    const { strategy } = harness();
    const state = strategy.reduce({
      state: strategy.initialState(),
      event: 'room:rejoined',
      payload: { roomCode: ROOM_CODE, playerId: 'a', room: room({ players: [player({ id: 'a' })] }), game: view({}) },
      me: A,
    });
    expect(state.view?.phase).toBe(InterferencePhase.CLUING);
  });

  it('reports game over only in GAME_OVER', () => {
    const { strategy, seat } = harness();
    const players = [player({ id: 'a' })];
    expect(strategy.isGameOver(seat({ me: A, room: room({ players }), game: view({}) }))).toBe(false);
    const over = seat({ me: A, room: room({ players }), game: view({ phase: InterferencePhase.GAME_OVER }) });
    expect(strategy.isGameOver(over)).toBe(true);
  });
});

describe('interference strategy: lobby', () => {
  it('plans bots into balanced teams in join order around the humans, keeping the team a bot already has while it has room', () => {
    const bots = new Set(['a', 'b', 'c', 'd', 'e', 'f']);
    const players = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => player({ id, team: i === 1 ? 2 : null }));
    expect(Object.fromEntries(planTeams({ players, teamCount: 3, botIds: bots }))).toEqual({
      a: 0,
      b: 2,
      c: 2,
      d: 0,
      e: 1,
      f: 1,
    });
    const unassigned = players.map((p) => ({ ...p, team: null }));
    expect([...planTeams({ players: unassigned, teamCount: 3, botIds: bots }).values()]).toEqual([0, 1, 2, 0, 1, 2]);
    const withHumans = [
      player({ id: 'h', team: 0 }),
      player({ id: 'x', team: 0 }),
      player({ id: 'a', team: 0 }),
      player({ id: 'b' }),
    ];
    expect(Object.fromEntries(planTeams({ players: withHumans, teamCount: 2, botIds: new Set(['a', 'b']) }))).toEqual({
      a: 1,
      b: 1,
    });
    const offline = [player({ id: 'h', team: 4 }), player({ id: 'a' }), player({ id: 'b', connected: false })];
    expect(Object.fromEntries(planTeams({ players: offline, teamCount: 2, botIds: new Set(['a', 'b']) }))).toEqual({
      a: 0,
    });
  });

  it('joins its planned team in TEAMS mode, in fill and solo mode', () => {
    const { seat, decide } = harness();
    const dto = room({
      players: [player({ id: 'h', team: 0 }), player({ id: 'a' }), player({ id: 'b' })],
      mode: InterferenceMode.TEAMS,
    });
    seat({ me: A, room: dto });
    const state = seat({ me: B, room: dto });
    for (const mode of ['fill', 'solo'] as const) {
      expect(decide({ me: B, state, mode })).toEqual([
        {
          event: InterferenceEvent.TeamJoin,
          payload: { team: 0 },
          key: 'team:0:0:0:null>0',
          auto: true,
          label: 'join team 1',
        },
      ]);
    }
    const settled = room({
      players: [player({ id: 'h', team: 0 }), player({ id: 'a', team: 1 }), player({ id: 'b', team: 0 })],
      mode: InterferenceMode.TEAMS,
    });
    expect(decide({ me: B, state: seat({ me: B, room: settled }) })).toEqual([]);
  });

  it('rejoins after the team count changes and changes back, which unassigns it', () => {
    const { seat, strategy, decide } = harness();
    const players = [player({ id: 'h', team: 0 }), player({ id: 'a' })];
    const dto = room({ players, mode: InterferenceMode.TEAMS });
    const first = decide({ me: A, state: seat({ me: A, room: dto }), mode: 'fill' });
    let state = seat({ me: A, room: dto });
    for (const teamCount of [3, 2]) {
      state = strategy.reduce({
        state,
        event: InterferenceEvent.SettingsUpdated,
        payload: { settings: { ...dto.settings, teamCount } },
        me: A,
      });
    }
    const again = decide({ me: A, state, mode: 'fill' });
    expect(again.map((action) => action.payload)).toEqual(first.map((action) => action.payload));
    expect(again[0].key).not.toBe(first[0].key);
  });

  it('does nothing in TOGETHER fill mode', () => {
    const { seat, decide } = harness();
    const state = seat({ me: A, room: room({ players: [player({ id: 'h' }), player({ id: 'a' })], hostId: 'h' }) });
    expect(decide({ me: A, state, mode: 'fill' })).toEqual([]);
  });

  it('solo host applies settings from options, then starts once everyone is seated', () => {
    const { seat, decide } = harness({ gameMode: InterferenceMode.TOGETHER, rounds: 3 });
    const players = [player({ id: 'a' }), player({ id: 'b' })];
    const defaults = seat({ me: A, room: room({ players }) });
    expect(decide({ me: A, state: defaults, swarmSize: 2 })).toEqual([
      {
        event: InterferenceEvent.SettingsUpdate,
        payload: {
          mode: InterferenceMode.TOGETHER,
          teamCount: 2,
          rounds: 3,
          turnsPerTeam: 3,
          turnsPerPlayer: 3,
          destructiveCount: 0,
          clueTimerSeconds: 15,
          guessTimerSeconds: 10,
        },
        key: 'settings',
        label: 'apply settings',
      },
    ]);

    const applied = room({ players });
    applied.settings = {
      ...applied.settings,
      rounds: 3,
      turnsPerTeam: 3,
      turnsPerPlayer: 3,
      clueTimerSeconds: 15,
      guessTimerSeconds: 10,
    };
    const ready = seat({ me: A, room: applied });
    expect(decide({ me: A, state: ready, swarmSize: 3 })).toEqual([]);
    expect(decide({ me: A, state: ready, swarmSize: 2 })).toEqual([
      { event: InterferenceEvent.GameStart, key: 'start:0', label: 'start the game' },
    ]);
    expect(decide({ me: B, state: seat({ me: B, room: applied }), swarmSize: 2 })).toEqual([]);
  });

  it('solo host waits for valid teams before starting', () => {
    const { seat, decide } = harness({ gameMode: InterferenceMode.TEAMS, teamCount: 2, rounds: 1 });
    const settle = (players: InterferencePlayerDTO[]) => {
      const dto = room({ players, mode: InterferenceMode.TEAMS });
      dto.settings = {
        ...dto.settings,
        rounds: 1,
        turnsPerTeam: 1,
        turnsPerPlayer: 1,
        clueTimerSeconds: 15,
        guessTimerSeconds: 10,
      };
      for (const [index, id] of ['b', 'c', 'd'].entries()) seat({ me: identity({ playerId: id, index }), room: dto });
      return seat({ me: A, room: dto });
    };
    const lopsided = settle(['a', 'b', 'c', 'd'].map((id, i) => player({ id, team: i < 3 ? 0 : 1 })));
    expect(decide({ me: A, state: lopsided })).toEqual([]);
    const balanced = settle(['a', 'b', 'c', 'd'].map((id, i) => player({ id, team: i % 2 })));
    expect(decide({ me: A, state: balanced })).toEqual([
      { event: InterferenceEvent.GameStart, key: 'start:0', label: 'start the game' },
    ]);
  });
});

describe('interference strategy: cluing', () => {
  const players = [player({ id: 'a' }), player({ id: 'b' }), player({ id: 'g' })];

  it('required clue giver submits a valid pool clue', () => {
    const { seat, decide } = harness();
    const state = seat({ me: A, room: room({ players }), game: view({}) });
    const [action] = decide({ me: A, state, rng: createRng(3) });
    expect(action.event).toBe(InterferenceEvent.ClueSubmit);
    expect(action.key).toBe('clue:1:1');
    const { text } = action.payload as { text: string };
    expect(INTERFERENCE_CLUE_POOL).toContain(text);
    expect(validateClue({ text, secretWord: 'tiger' })).toBeNull();
  });

  it('never clues the secret word itself', () => {
    for (let seed = 0; seed < 50; seed++) {
      expect(chooseClue({ secretWord: 'Water', rng: createRng(seed) })).not.toBe('water');
    }
    expect(chooseClue({ secretWord: 'bigs', rng: fixedRng(false) })).toBe('small');
  });

  it('bots duplicating on purpose pick the same clue for the same word', () => {
    const picks = [1, 2, 3, 4].map(() => chooseClue({ secretWord: 'lantern', rng: fixedRng(true) }));
    expect(new Set(picks).size).toBe(1);
  });

  it('a required clue giver never skips, an optional opponent may', () => {
    const { seat, decide } = harness();
    const teams = view({
      mode: InterferenceMode.TEAMS,
      guesserTeam: 0,
      participants: [
        participant({ playerId: 'a', team: 0, required: true }),
        participant({ playerId: 'b', team: 1, required: false }),
      ],
    });
    const mate = decide({ me: A, state: seat({ me: A, room: room({ players }), game: teams }), rng: fixedRng(true) });
    expect(mate[0].event).toBe(InterferenceEvent.ClueSubmit);
    const opponent = decide({
      me: B,
      state: seat({ me: B, room: room({ players }), game: teams }),
      rng: fixedRng(true),
    });
    expect(opponent).toEqual([{ event: InterferenceEvent.ClueSkip, key: 'clue:1:1', label: 'skip clue' }]);
    const submitting = decide({
      me: B,
      state: seat({ me: B, room: room({ players }), game: teams }),
      rng: fixedRng(false),
    });
    expect(submitting[0].event).toBe(InterferenceEvent.ClueSubmit);
  });

  it('guesser and clue givers who already acted do nothing', () => {
    const { seat, decide } = harness();
    const guesser = view({ myRole: InterferenceRole.GUESSER, secretWord: null, myClueState: null });
    expect(decide({ me: G, state: seat({ me: G, room: room({ players }), game: guesser }) })).toEqual([]);
    const done = view({ myClueState: ClueState.SUBMITTED, myClue: 'big' });
    expect(decide({ me: A, state: seat({ me: A, room: room({ players }), game: done }) })).toEqual([]);
  });
});

const OPEN_VOTE = { votes: 0, needed: 2, canVote: true, voted: false };

describe('interference strategy: review', () => {
  const players = [player({ id: 'h' }), player({ id: 'a' }), player({ id: 'b' }), player({ id: 'g' })];
  const clues = [
    { text: 'big', cancelled: false, authorId: 'a', authorName: 'a', authorTeam: null },
    { text: 'small', cancelled: false, authorId: 'b', authorName: 'b', authorTeam: null },
  ];
  const review = (overrides: Partial<InterferenceGameView> = {}) =>
    view({
      phase: InterferencePhase.REVIEW,
      clues,
      clueCount: 2,
      canToggle: true,
      canLockIn: true,
      stepVote: OPEN_VOTE,
      participants: [participant({ playerId: 'a' }), participant({ playerId: 'b' })],
      ...overrides,
    });

  it('every eligible bot votes to lock in promptly when no human is eligible, and nobody toggles', () => {
    const { seat, decide } = harness();
    const state = seat({ me: A, room: room({ players }), game: review() });
    seat({ me: B, room: room({ players }), game: review() });
    for (const mode of ['solo', 'fill'] as const) {
      expect(decide({ me: A, state, mode, rng: fixedRng(true) })).toEqual([
        {
          event: InterferenceEvent.ReviewLock,
          key: 'lock:1:1',
          delayMs: undefined,
          revalidate: true,
          label: 'vote to lock in round 1',
        },
      ]);
    }
    const second = seat({ me: B, room: room({ players }), game: review() });
    expect(decide({ me: B, state: second, rng: fixedRng(true) })).toHaveLength(1);
    const voted = review({ stepVote: { ...OPEN_VOTE, votes: 1, voted: true } });
    expect(decide({ me: B, state: seat({ me: B, room: room({ players }), game: voted }) })).toEqual([]);
    const opponent = seat({ me: B, room: room({ players }), game: review({ canLockIn: false }) });
    expect(decide({ me: B, state: opponent, rng: fixedRng(true) })).toEqual([]);
  });

  it('SOLO review: the first bot giver, destructive or not, locks in like in TOGETHER', () => {
    const { seat, decide } = harness();
    const solo = review({ mode: InterferenceMode.SOLO, isDestructive: true, destructiveCount: 1 });
    const state = seat({ me: A, room: room({ players }), game: solo });
    expect(decide({ me: A, state, mode: 'solo', rng: fixedRng(true) }).map((a) => a.event)).toEqual([
      InterferenceEvent.ReviewLock,
    ]);
  });

  it('waits the review delay when a human can lock in', () => {
    const { seat, decide } = harness({ reviewDelayMs: 20_000 });
    const withHuman = review({
      participants: [participant({ playerId: 'h' }), participant({ playerId: 'a' }), participant({ playerId: 'b' })],
    });
    seat({ me: B, room: room({ players }), game: withHuman });
    const state = seat({ me: A, room: room({ players }), game: withHuman });
    expect(decide({ me: A, state, mode: 'fill', rng: fixedRng(true) })).toEqual([
      {
        event: InterferenceEvent.ReviewLock,
        key: 'lock:1:1',
        delayMs: 20_000,
        revalidate: true,
        label: 'vote to lock in round 1 (or vote yourself in the browser)',
      },
    ]);
  });

  it('fill: waits the review delay when a human opponent can toggle but not lock in', () => {
    const { seat, decide } = harness();
    const teams = review({
      mode: InterferenceMode.TEAMS,
      guesserTeam: 1,
      participants: [
        participant({ playerId: 'h', team: 0, required: false }),
        participant({ playerId: 'a', team: 1 }),
        participant({ playerId: 'b', team: 1 }),
      ],
    });
    seat({ me: B, room: room({ players }), game: teams });
    const state = seat({ me: A, room: room({ players }), game: teams });
    expect(lockInEligible(teams).map((p) => p.playerId)).toEqual(['a', 'b']);
    expect(decide({ me: A, state, mode: 'fill' })).toEqual([
      {
        event: InterferenceEvent.ReviewLock,
        key: 'lock:1:1',
        delayMs: 20_000,
        revalidate: true,
        label: 'vote to lock in round 1',
      },
    ]);
  });

  it('fill: locks in promptly when the only human is the guesser or disconnected', () => {
    const { seat, decide } = harness();
    const withAbsentHuman = review({
      participants: [
        participant({ playerId: 'h', connected: false }),
        participant({ playerId: 'a' }),
        participant({ playerId: 'b' }),
      ],
    });
    seat({ me: B, room: room({ players }), game: withAbsentHuman });
    const state = seat({ me: A, room: room({ players }), game: withAbsentHuman });
    expect(decide({ me: A, state, mode: 'fill' })).toEqual([
      {
        event: InterferenceEvent.ReviewLock,
        key: 'lock:1:1',
        delayMs: undefined,
        revalidate: true,
        label: 'vote to lock in round 1',
      },
    ]);
  });

  it('lock in falls back to any connected participant when the guesser team has none', () => {
    const teams = review({
      mode: InterferenceMode.TEAMS,
      guesserTeam: 1,
      participants: [
        participant({ playerId: 'a', team: 0 }),
        participant({ playerId: 'b', team: 1, connected: false }),
      ],
    });
    expect(lockInEligible(teams).map((p) => p.playerId)).toEqual(['a']);
  });

  it('the guesser does nothing during review', () => {
    const { seat, decide } = harness();
    const guesser = review({
      myRole: InterferenceRole.GUESSER,
      clues: null,
      secretWord: null,
      canToggle: false,
      canLockIn: false,
    });
    expect(
      decide({ me: G, state: seat({ me: G, room: room({ players }), game: guesser }), rng: fixedRng(true) }),
    ).toEqual([]);
  });
});

describe('interference strategy: guessing', () => {
  const players = [player({ id: 'a' }), player({ id: 'g' })];
  const guessing = view({
    phase: InterferencePhase.GUESSING,
    myRole: InterferenceRole.GUESSER,
    secretWord: null,
    canGuess: true,
    clues: [{ text: 'stripes', cancelled: false }],
  });

  it('guesses the first surviving clue', () => {
    const { seat, decide } = harness();
    const state = seat({ me: G, room: room({ players }), game: guessing });
    expect(decide({ me: G, state, mode: 'fill' })).toEqual([
      {
        event: InterferenceEvent.GuessSubmit,
        payload: { text: 'stripes' },
        key: 'guess:1:1',
        label: 'guess "stripes"',
      },
    ]);
  });

  it('guesses the fixed fallback when no clue survived', () => {
    const { seat, decide } = harness();
    const state = seat({ me: G, room: room({ players }), game: { ...guessing, clues: [] } });
    expect(decide({ me: G, state, rng: fixedRng(false) })).toEqual([
      {
        event: InterferenceEvent.GuessSubmit,
        payload: { text: NO_CLUE_GUESS },
        key: 'guess:1:1',
        label: `guess "${NO_CLUE_GUESS}"`,
      },
    ]);
  });

  it('clue givers do nothing while the guesser guesses', () => {
    const { seat, decide } = harness();
    const state = seat({ me: A, room: room({ players }), game: view({ phase: InterferencePhase.GUESSING }) });
    expect(decide({ me: A, state, rng: fixedRng(true) })).toEqual([]);
  });
});

describe('interference strategy: round result and game over', () => {
  const players = [player({ id: 'h' }), player({ id: 'a' }), player({ id: 'b' })];
  const result = view({ phase: InterferencePhase.ROUND_RESULT, roundNumber: 2, stepVote: OPEN_VOTE });

  it('with no human connected, every bot votes right away', () => {
    const { seat, decide } = harness();
    const dto = room({ players: players.slice(1) });
    seat({ me: B, room: dto, game: result });
    expect(decide({ me: A, state: seat({ me: A, room: dto, game: result }) })).toEqual([
      {
        event: InterferenceEvent.RoundNext,
        key: 'next:1:2',
        delayMs: undefined,
        minDelayMs: RESULT_HOLD_MS + 250,
        revalidate: true,
        label: 'vote for next round',
      },
    ]);
    expect(decide({ me: B, state: seat({ me: B, room: dto, game: result }) })).toHaveLength(1);
  });

  it('with a human connected, a bot votes after the result delay, or promptly once someone has voted', () => {
    const { seat, decide } = harness({ resultDelayMs: 12_000 });
    const dto = room({ players, hostId: 'h' });
    const state = seat({ me: A, room: dto, game: result });
    seat({ me: B, room: dto, game: result });
    expect(decide({ me: A, state, mode: 'fill' })).toEqual([
      {
        event: InterferenceEvent.RoundNext,
        key: 'next:1:2',
        delayMs: 12_000,
        minDelayMs: RESULT_HOLD_MS + 250,
        revalidate: true,
        label: 'vote for next round (or vote yourself in the browser)',
      },
    ]);
    const started = { ...result, stepVote: { ...OPEN_VOTE, votes: 1 } };
    expect(decide({ me: A, state: seat({ me: A, room: dto, game: started }), mode: 'fill' })[0]).toMatchObject({
      key: 'next-along:1:2',
      delayMs: undefined,
    });
  });

  it('GAME_OVER: bots join a team when the host switches to TEAMS for a rematch', () => {
    const { seat, decide } = harness();
    const dto = room({
      players: [player({ id: 'h', team: 0 }), player({ id: 'a' })],
      hostId: 'h',
      mode: InterferenceMode.TEAMS,
    });
    const state = seat({ me: A, room: dto, game: view({ phase: InterferencePhase.GAME_OVER }) });
    expect(decide({ me: A, state, mode: 'fill' })).toEqual([
      {
        event: InterferenceEvent.TeamJoin,
        payload: { team: 1 },
        key: 'team:0:0:0:null>1',
        auto: true,
        label: 'join team 2',
      },
    ]);
  });

  it('GAME_OVER: no actions, bots stay seated', () => {
    const { seat, decide } = harness();
    const state = seat({ me: A, room: room({ players }), game: view({ phase: InterferencePhase.GAME_OVER }) });
    expect(decide({ me: A, state, mode: 'fill' })).toEqual([]);
    expect(decide({ me: A, state, mode: 'solo' })).toEqual([]);
  });
});

describe('interference strategy: SOLO', () => {
  const players = [player({ id: 'a' }), player({ id: 'b' }), player({ id: 'c' }), player({ id: 'g' })];

  it('a destructive bot submits a valid pool clue with the same label a constructive clue gets', () => {
    const { seat, decide } = harness();
    for (const [seed, hit] of [
      [1, true],
      [2, false],
    ] as const) {
      const game = view({ mode: InterferenceMode.SOLO, isDestructive: true, destructiveCount: 1, scores: [] });
      const state = seat({ me: A, room: room({ players, mode: InterferenceMode.SOLO }), game });
      const [action] = decide({ me: A, state, rng: hit ? fixedRng(true) : createRng(seed) });
      expect(action.event).toBe(InterferenceEvent.ClueSubmit);
      const { text } = action.payload as { text: string };
      expect(validateClue({ text, secretWord: 'tiger' })).toBeNull();
      expect(action.label).toBe(`submit clue "${text}"`);
    }
  });

  it('a copying destructive clue giver picks the shared clue constructive bots copy', () => {
    const { seat, decide } = harness();
    const constructive = seat({
      me: B,
      room: room({ players, mode: InterferenceMode.SOLO }),
      game: view({ mode: InterferenceMode.SOLO }),
    });
    const destructive = seat({
      me: A,
      room: room({ players, mode: InterferenceMode.SOLO }),
      game: view({ mode: InterferenceMode.SOLO, isDestructive: true }),
    });
    const [constructiveClue] = decide({ me: B, state: constructive, rng: fixedRng(true) });
    const [destructiveClue] = decide({ me: A, state: destructive, rng: fixedRng(true) });
    expect(destructiveClue.payload).toEqual(constructiveClue.payload);
  });

  it('the solo host clamps turns each to its max and starts SOLO without teams', () => {
    const { seat, decide } = harness({ gameMode: InterferenceMode.SOLO, rounds: 9, destructiveCount: 2 });
    const [apply] = decide({ me: A, state: seat({ me: A, room: room({ players, mode: InterferenceMode.SOLO }) }) });
    expect(apply.payload).toMatchObject({
      mode: InterferenceMode.SOLO,
      turnsPerPlayer: 5,
      destructiveCount: 2,
      rounds: 9,
    });
    const applied = room({ players, mode: InterferenceMode.SOLO });
    applied.settings = {
      ...applied.settings,
      rounds: 9,
      turnsPerTeam: 9,
      turnsPerPlayer: 5,
      destructiveCount: 2,
      clueTimerSeconds: 15,
      guessTimerSeconds: 10,
    };
    expect(decide({ me: A, state: seat({ me: A, room: applied }), swarmSize: 4 })).toEqual([
      { event: InterferenceEvent.GameStart, key: 'start:0', label: 'start the game' },
    ]);
  });

  it('parses mode=solo and destructive', () => {
    expect(parseInterferenceOptions({ mode: 'solo', destructive: '0' })).toEqual({
      gameMode: InterferenceMode.SOLO,
      destructiveCount: 0,
    });
    expect(parseInterferenceOptions({ mode: 'SOLO', destructive: '3' })).toEqual({
      gameMode: InterferenceMode.SOLO,
      destructiveCount: 3,
    });
  });
});

describe('parseInterferenceOptions', () => {
  it('parses every key', () => {
    expect(
      parseInterferenceOptions({
        mode: 'teams',
        teams: '3',
        rounds: '2',
        clueTimer: '0',
        guessTimer: '20',
        reviewDelay: '5',
        resultDelay: '0',
      }),
    ).toEqual({
      gameMode: InterferenceMode.TEAMS,
      teamCount: 3,
      rounds: 2,
      clueTimerSeconds: 0,
      guessTimerSeconds: 20,
      reviewDelayMs: 5000,
      resultDelayMs: 0,
    });
  });

  it('rejects unknown keys and bad values', () => {
    expect(() => parseInterferenceOptions({ bogus: '1' })).toThrow('Unknown interference option');
    expect(() => parseInterferenceOptions({ mode: 'duel' })).toThrow('together, teams or solo');
    expect(() => parseInterferenceOptions({ destructive: '6' })).toThrow('from 1 to 5');
    expect(() => parseInterferenceOptions({ teams: '7' })).toThrow('from 2 to 6');
    expect(() => parseInterferenceOptions({ clueTimer: '5' })).toThrow('from 15 to 300');
    expect(() => parseInterferenceOptions({ hitRate: '0.5' })).toThrow('Unknown interference option');
    expect(() => parseInterferenceOptions({ reviewDelay: 'x' })).toThrow('from 0 to 600');
  });
});

describe('interference strategy: host handback', () => {
  const players = [player({ id: 'a' }), player({ id: 'h1' }), player({ id: 'b' }), player({ id: 'h2' })];
  const handback = (target: string, version: number) => ({
    event: InterferenceEvent.HostTransfer,
    payload: { targetId: target },
    key: `host:${target}:${version}`,
    auto: true,
    label: `hand host back to ${target}`,
  });

  it('fill: a bot host hands host to the earliest joined connected human, as an auto action', () => {
    const { seat, decide } = harness();
    seat({ me: B, room: room({ players, hostId: 'a' }) });
    const state = seat({ me: A, room: room({ players, hostId: 'a' }) });
    expect(decide({ me: A, state, mode: 'fill' })).toEqual([handback('h1', 1)]);
    expect(decide({ me: B, state: seat({ me: B, room: room({ players, hostId: 'a' }) }), mode: 'fill' })).toEqual([]);

    const h1Away = players.map((p) => (p.id === 'h1' ? { ...p, connected: false } : p));
    const awayState = seat({ me: A, room: room({ players: h1Away, hostId: 'a' }) });
    expect(decide({ me: A, state: awayState, mode: 'fill' })).toEqual([handback('h2', 1)]);
  });

  it('keeps host in solo mode, or when no human is connected', () => {
    const { seat, decide } = harness();
    seat({ me: B, room: room({ players: [player({ id: 'a' }), player({ id: 'b' })] }) });
    const botsOnly = seat({ me: A, room: room({ players: [player({ id: 'a' }), player({ id: 'b' })] }) });
    expect(decide({ me: A, state: botsOnly, mode: 'fill' })).toEqual([]);
    const withHuman = seat({ me: A, room: room({ players, hostId: 'a' }) });
    expect(decide({ me: A, state: withHuman, mode: 'solo' }).map((a) => a.event)).not.toContain(
      InterferenceEvent.HostTransfer,
    );
  });

  it('runs alongside the phase action and gets a fresh key each time host comes back', () => {
    const { strategy, seat, decide } = harness();
    seat({ me: B, room: room({ players, hostId: 'a' }) });
    const result = view({ phase: InterferencePhase.ROUND_RESULT, roundNumber: 2, stepVote: OPEN_VOTE });
    const state = seat({ me: A, room: room({ players, hostId: 'a' }), game: result });
    expect(decide({ me: A, state, mode: 'fill' }).map((a) => a.event)).toEqual([
      InterferenceEvent.HostTransfer,
      InterferenceEvent.RoundNext,
    ]);
    const humanHost = strategy.reduce({ state, event: 'room:host-updated', payload: { hostId: 'h1' }, me: A });
    expect(decide({ me: A, state: humanHost, mode: 'fill' }).map((a) => a.event)).toEqual([
      InterferenceEvent.RoundNext,
    ]);
    const botAgain = strategy.reduce({ state: humanHost, event: 'room:host-updated', payload: { hostId: 'a' }, me: A });
    expect(decide({ me: A, state: botAgain, mode: 'fill' })[0]).toEqual(handback('h1', 3));
  });
});

describe('interference strategy: a second game in the same room', () => {
  it('acts again after Play Again and after End game, with the same scheduler', () => {
    const { strategy, seat } = harness();
    const scheduler = new ActionScheduler({ emit: () => {}, timing: FAST_TIMING, rng: createRng(1) });
    const players = [player({ id: 'a' }), player({ id: 'b' }), player({ id: 'g' })];
    const dto = room({ players, hostId: 'g' });
    const scheduled = (state: InterferenceBotState) =>
      scheduler
        .schedule(strategy.decide({ state, me: A, rng: createRng(1), mode: 'fill', swarmSize: 1 }))
        .map((action) => action.event);
    const next = (state: InterferenceBotState, event: string, payload: unknown) =>
      strategy.reduce({ state, event, payload, me: A });

    let state = seat({ me: A, room: dto, game: view({}) });
    expect(scheduled(state)).toEqual([InterferenceEvent.ClueSubmit]);
    state = next(state, InterferenceEvent.GameState, view({ phase: InterferencePhase.GAME_OVER }));
    state = next(state, InterferenceEvent.GameState, view({}));
    expect(scheduled(state)).toEqual([InterferenceEvent.ClueSubmit]);
    state = next(state, InterferenceEvent.GameState, view({ phase: InterferencePhase.GAME_OVER }));
    state = next(state, InterferenceEvent.GameReset, { room: dto });
    state = next(state, InterferenceEvent.GameState, view({}));
    expect(scheduled(state)).toEqual([InterferenceEvent.ClueSubmit]);
    scheduler.cancelAll();
  });
});

/**
 * Plays the team:join flow against a tiny fake server: bots join one by one (the server tells seated bots with
 * room:player-joined), every decided team:join is queued, and the test picks the order the queue lands in (the
 * engine's random think time). Each landed join changes the server roster and broadcasts team:updated.
 */
function teamSimulation({ humans, teamCount = 2 }: { humans: InterferencePlayerDTO[]; teamCount?: number }) {
  const strategy = createInterferenceStrategy();
  const bots = new Map<string, BotIdentity>();
  const states = new Map<string, InterferenceBotState>();
  const keys = new Map<string, Set<string>>();
  const moves = new Map<string, number>();
  const pending: { botId: string; team: number }[] = [];
  let players = [...humans];
  const dto = () => room({ players, hostId: humans[0].id, mode: InterferenceMode.TEAMS, teamCount });

  const decideFor = (botId: string) => {
    const state = states.get(botId)!;
    const me = bots.get(botId)!;
    for (const action of strategy.decide({ state, me, rng: fixedRng(false), mode: 'fill', swarmSize: bots.size })) {
      if (action.event !== InterferenceEvent.TeamJoin || keys.get(botId)!.has(action.key!)) continue;
      keys.get(botId)!.add(action.key!);
      pending.push({ botId, team: (action.payload as { team: number }).team });
    }
  };
  const broadcast = ({ event, payload }: { event: string; payload: unknown }) => {
    for (const [id, me] of bots) {
      states.set(id, strategy.reduce({ state: states.get(id)!, event, payload, me }));
      decideFor(id);
    }
  };
  const setTeam = ({ id, team }: { id: string; team: number | null }) => {
    players = players.map((p) => (p.id === id ? { ...p, team } : p));
    broadcast({ event: InterferenceEvent.TeamUpdated, payload: { players } });
  };
  const join = (id: string) => {
    const joined = player({ id });
    players = [...players, joined];
    broadcast({ event: 'room:player-joined', payload: { player: joined } });
    const me = identity({ playerId: id, index: bots.size });
    bots.set(id, me);
    keys.set(id, new Set());
    moves.set(id, 0);
    const payload = { roomCode: ROOM_CODE, playerId: id, room: dto() };
    states.set(id, strategy.reduce({ state: strategy.initialState(), event: 'room:joined', payload, me }));
    decideFor(id);
  };
  /** Lands queued joins until none is left. `pick` chooses which queued join lands next. */
  const flush = ({ pick }: { pick: (count: number) => number }) => {
    for (let guard = 0; pending.length > 0 && guard < 200; guard++) {
      const [{ botId, team }] = pending.splice(pick(pending.length), 1);
      if (players.find((p) => p.id === botId)!.team === team) continue;
      moves.set(botId, moves.get(botId)! + 1);
      setTeam({ id: botId, team });
    }
    expect(pending).toEqual([]);
  };
  const sizes = () => Array.from({ length: teamCount }, (_, team) => players.filter((p) => p.team === team).length);
  return { join, setTeam, flush, moves, sizes };
}

describe('interference strategy: team planning while bots join', () => {
  const botNames = ['b1', 'b2', 'b3', 'b4', 'b5'];

  it('every bot moves once when all joins are decided before any lands', () => {
    const sim = teamSimulation({ humans: [player({ id: 'h', team: 1 })] });
    botNames.forEach(sim.join);
    sim.flush({ pick: (count) => count - 1 });
    expect([...sim.moves.values()]).toEqual([1, 1, 1, 1, 1]);
    expect(sim.sizes()).toEqual([3, 3]);
  });

  it('every bot moves once when joins land between bot arrivals in random order', () => {
    for (let seed = 0; seed < 20; seed++) {
      const rng = createRng(seed);
      const sim = teamSimulation({ humans: [player({ id: 'h', team: 0 }), player({ id: 'x', team: 0 })] });
      for (const name of botNames) {
        sim.join(name);
        if (rng.chance(0.5)) sim.flush({ pick: (count) => rng.int({ min: 0, max: count - 1 }) });
      }
      sim.flush({ pick: (count) => rng.int({ min: 0, max: count - 1 }) });
      expect([...sim.moves.values()]).toEqual([1, 1, 1, 1, 1]);
      expect(sim.sizes()).toEqual([4, 3]);
    }
  });

  it('bots stay put when the human picks a team after they settled (the 4XSD log)', () => {
    const rng = createRng(7);
    const sim = teamSimulation({ humans: [player({ id: 'h' })] });
    botNames.forEach(sim.join);
    sim.flush({ pick: (count) => rng.int({ min: 0, max: count - 1 }) });
    sim.setTeam({ id: 'h', team: 1 });
    sim.flush({ pick: (count) => rng.int({ min: 0, max: count - 1 }) });
    expect([...sim.moves.values()]).toEqual([1, 1, 1, 1, 1]);
    expect(sim.sizes()).toEqual([3, 3]);
  });

  it('a bot rejoins every time the plan flips back, never deduped', () => {
    const sim = teamSimulation({ humans: [player({ id: 'h', team: 0 })] });
    sim.join('b1');
    sim.flush({ pick: () => 0 });
    expect(sim.sizes()).toEqual([1, 1]);
    for (const team of [1, 0, 1, 0]) {
      sim.setTeam({ id: 'h', team });
      sim.flush({ pick: () => 0 });
      expect(sim.sizes()).toEqual([1, 1]);
    }
    expect(sim.moves.get('b1')).toBe(5);
  });
});
