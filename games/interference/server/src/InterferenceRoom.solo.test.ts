import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  InterferenceMode,
  InterferencePhase,
  InterferenceRole,
  MIN_CONSTRUCTIVE_GIVERS,
  RESULT_HOLD_MS,
  RoundOutcome,
  SOLO_POINTS,
  VoidReason,
  destructivesFor,
  type InterferenceGameView,
  type InterferenceSettings,
} from '@games/interference-shared';
import { DISCONNECT_GRACE_MS, InterferenceRoom } from './InterferenceRoom.js';

const rooms: InterferenceRoom[] = [];

function makeRoom({
  players,
  settings,
}: {
  players: number;
  settings?: Partial<InterferenceSettings>;
}): InterferenceRoom {
  const room = new InterferenceRoom('ABCD', 'p1');
  for (let i = 1; i <= players; i++) room.addPlayer(`p${i}`, `Player${i}`, `sock${i}`);
  room.updateSettings({ mode: InterferenceMode.SOLO, clueTimerSeconds: 0, guessTimerSeconds: 0, ...settings });
  rooms.push(room);
  return room;
}

function solo({
  players = 5,
  settings,
}: { players?: number; settings?: Partial<InterferenceSettings> } = {}): InterferenceRoom {
  const room = makeRoom({ players, settings });
  // The guessing order is shuffled first: keep it in join order, then leave the dealing random.
  const random = vi.spyOn(Math, 'random');
  for (let i = 1; i < room.getActivePlayers().length; i++) random.mockReturnValueOnce(0.999999);
  room.startGame();
  return room;
}

/** Distinct valid clues that can never match the secret word. */
const SAFE_CLUES = ['zephyrx', 'quixotx', 'blorpx', 'wumpusx', 'snarkx', 'grizzx', 'plonkx', 'frobx', 'glimx'];

function givers(room: InterferenceRoom): string[] {
  return room.game!.participantIds;
}

function destructive(room: InterferenceRoom): string[] {
  return room.game!.destructiveIds;
}

function constructive(room: InterferenceRoom): string[] {
  return givers(room).filter((id) => !destructive(room).includes(id));
}

function submitAll(room: InterferenceRoom, ids: string[] = givers(room)): void {
  ids.forEach((playerId, i) => room.submitClue({ playerId, text: SAFE_CLUES[i] }));
}

function nextRoundNow(room: InterferenceRoom): void {
  if (room.game) room.game.resultAt = Date.now() - RESULT_HOLD_MS;
  for (const p of room.getActivePlayers())
    if (room.voteNextRound({ playerId: p.id }) && room.phase !== InterferencePhase.ROUND_RESULT) return;
}

type Plan = 'correct' | 'wrong' | 'timeout';

/** Every clue giver votes to lock in. */
function lockAll(room: InterferenceRoom): void {
  for (const playerId of room.game!.participantIds) room.lockIn({ playerId });
}

/** REVIEW in SOLO works as in TOGETHER: the clue givers vote to lock in. */
function lockReview(room: InterferenceRoom): void {
  expect(room.phase).toBe(InterferencePhase.REVIEW);
  lockAll(room);
  expect(room.phase).toBe(InterferencePhase.GUESSING);
}

function finishGuess(room: InterferenceRoom, plan: Plan): void {
  const guesserId = room.game!.guesserId;
  if (room.phase === InterferencePhase.REVIEW) lockReview(room);
  if (plan === 'timeout') room.handleTimerExpired();
  else room.submitGuess({ playerId: guesserId, text: plan === 'correct' ? room.game!.word : 'notthewordx' });
}

function playRound(room: InterferenceRoom, plan: Plan): void {
  submitAll(room);
  finishGuess(room, plan);
}

/** Small seeded generator (mulberry32) so dealing tests are repeatable. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function viewOf(room: InterferenceRoom, playerId: string): InterferenceGameView {
  return room.getViewFor({ playerId })!;
}

afterEach(() => {
  for (const room of rooms.splice(0)) room.clearTimer();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('destructivesFor', () => {
  it('Auto is ceil(givers / 3), always leaving two constructive givers', () => {
    const auto = Array.from({ length: 13 }, (_, givers) => destructivesFor({ givers, setting: 0 }));
    expect(auto).toEqual([0, 0, 0, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4]);
  });

  it('a fixed count is clamped to leave two constructive givers', () => {
    for (let setting = 1; setting <= 5; setting++) {
      for (let givers = 0; givers <= 12; givers++) {
        const count = destructivesFor({ givers, setting });
        expect(count).toBe(Math.max(0, Math.min(setting, givers - MIN_CONSTRUCTIVE_GIVERS)));
      }
    }
  });
});

describe('SOLO lobby', () => {
  it('accepts SOLO and clamps destructiveCount (0 is Auto) and turnsPerPlayer', () => {
    const room = makeRoom({ players: 4 });
    expect(room.settings.mode).toBe(InterferenceMode.SOLO);
    expect(room.settings.destructiveCount).toBe(0);
    expect(room.settings.turnsPerPlayer).toBe(2);
    room.updateSettings({ destructiveCount: 7, turnsPerPlayer: 9 });
    expect(room.settings.destructiveCount).toBe(5);
    expect(room.settings.turnsPerPlayer).toBe(5);
    room.updateSettings({ destructiveCount: -3, turnsPerPlayer: 0 });
    expect(room.settings.destructiveCount).toBe(0);
    expect(room.settings.turnsPerPlayer).toBe(1);
    room.updateSettings({ destructiveCount: 3 });
    expect(room.settings.destructiveCount).toBe(3);
    room.updateSettings({ mode: 'NOPE' as InterferenceSettings['mode'] });
    expect(room.settings.mode).toBe(InterferenceMode.SOLO);
  });

  it('needs four connected players and ignores teams', () => {
    const room = makeRoom({ players: 3 });
    expect(room.canStart()).toBe('Need at least 4 players to start.');
    room.addPlayer('p4', 'Player4', 'sock4');
    room.getPlayer('p4')!.connected = false;
    expect(room.canStart()).toBe('Need at least 4 players to start.');
    room.getPlayer('p4')!.connected = true;
    expect(room.canStart()).toBeNull();
    room.updateSettings({ mode: InterferenceMode.TEAMS, teamCount: 3 });
    room.joinTeam({ playerId: 'p1', team: 2 });
    room.updateSettings({ mode: InterferenceMode.SOLO });
    expect(room.canStart()).toBeNull();
  });
});

describe('SOLO dealing', () => {
  it('deals the exact count every round for 4 to 10 players, never the guesser, only participants', () => {
    for (let players = 4; players <= 10; players++) {
      const room = solo({ players, settings: { turnsPerPlayer: 1 } });
      while (room.phase !== InterferencePhase.GAME_OVER) {
        const game = room.game!;
        const expected = Math.ceil((players - 1) / 3);
        expect(game.destructiveIds).toHaveLength(expected);
        expect(game.destructiveCount).toBe(expected);
        expect(game.destructiveIds).not.toContain(game.guesserId);
        for (const id of game.destructiveIds) expect(game.participantIds).toContain(id);
        expect(new Set(game.destructiveIds).size).toBe(expected);
        expect(players - 1 - expected).toBeGreaterThanOrEqual(MIN_CONSTRUCTIVE_GIVERS);
        playRound(room, 'wrong');
        nextRoundNow(room);
      }
    }
  });

  it('a fixed count deals that many, clamped for small rooms', () => {
    expect(destructive(solo({ players: 8, settings: { destructiveCount: 1 } }))).toHaveLength(1);
    expect(destructive(solo({ players: 8, settings: { destructiveCount: 5 } }))).toHaveLength(5);
    expect(destructive(solo({ players: 4, settings: { destructiveCount: 5 } }))).toHaveLength(1);
  });

  it('is uniform over players, not tied to seat order', () => {
    vi.spyOn(Math, 'random').mockImplementation(seededRandom(42));
    const players = 7;
    const hits = new Map<string, number>();
    const starts = 3000;
    let destructivesPerRound = 0;
    for (let i = 0; i < starts; i++) {
      const room = makeRoom({ players });
      room.startGame();
      destructivesPerRound = destructive(room).length;
      for (const id of destructive(room)) hits.set(id, (hits.get(id) ?? 0) + 1);
      room.clearTimer();
      rooms.pop();
    }
    // Everyone is equally likely to guess first, and then equally likely to be dealt a destructive clue giver.
    const expectedRate = destructivesPerRound / players;
    for (let i = 1; i <= players; i++) {
      expect(Math.abs((hits.get(`p${i}`) ?? 0) / starts - expectedRate)).toBeLessThan(0.03);
    }
  });
});

describe('SOLO phases', () => {
  it('goes from CLUING to REVIEW once every giver sent a clue, and lock in reaches GUESSING', () => {
    const room = solo();
    expect(room.phase).toBe(InterferencePhase.CLUING);
    submitAll(room, givers(room).slice(0, -1));
    expect(room.phase).toBe(InterferencePhase.CLUING);
    submitAll(room);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    lockAll(room);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
  });

  it('clue timer expiry goes to REVIEW with whatever was sent', () => {
    vi.useFakeTimers();
    const room = solo({ settings: { clueTimerSeconds: 30 } });
    submitAll(room, givers(room).slice(0, 1));
    vi.advanceTimersByTime(30_000);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    expect(room.game!.clues).toHaveLength(1);
  });

  it('REVIEW with no connected giver locks in after the disconnect grace', () => {
    vi.useFakeTimers();
    const room = solo({ players: 5 });
    submitAll(room);
    for (const id of givers(room)) room.getPlayer(id)!.connected = false;
    room.reconcile();
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
  });

  it('cancels duplicates and plurals automatically, then any giver, destructive clue giver included, may toggle any clue', () => {
    const room = solo({ players: 5 });
    const [a, b, c, d] = givers(room);
    room.submitClue({ playerId: a, text: 'blorp' });
    room.submitClue({ playerId: b, text: 'blorps' });
    room.submitClue({ playerId: c, text: 'catx' });
    expect(room.skipClue({ playerId: d })).toBe(false);
    room.submitClue({ playerId: d, text: 'CATX' });
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    expect(room.game!.clues.every((clue) => clue.cancelled && clue.toggledBy === null)).toBe(true);
    const guesserView = viewOf(room, room.game!.guesserId);
    expect(guesserView.clues).toBeNull();
    expect(guesserView.clueCount).toBe(4);
    expect(guesserView.canToggle).toBe(false);
    for (const id of givers(room)) expect(viewOf(room, id).canToggle).toBe(true);
    const destructiveId = destructive(room)[0];
    expect(room.toggleClue({ playerId: destructiveId, authorId: c })).toBe(true);
    expect(room.toggleClue({ playerId: room.game!.guesserId, authorId: d })).toBe(false);
    lockAll(room);
    expect(viewOf(room, room.game!.guesserId).clues).toEqual([{ text: 'catx', cancelled: false }]);
  });

  it('records who toggled a clue by hand, for givers and at the result, never for the guesser', () => {
    const room = solo({ players: 5, settings: { showClueAuthors: true } });
    const [a, b] = givers(room);
    submitAll(room);
    const name = room.getPlayer(b)!.name;
    room.toggleClue({ playerId: b, authorId: a });
    expect(room.game!.clues.find((c) => c.authorId === a)!.toggledBy).toBe(b);
    const cancelled = viewOf(room, a).clues!.find((c) => c.authorId === a)!;
    expect(cancelled).toMatchObject({ cancelled: true, toggledByName: name });
    room.toggleClue({ playerId: a, authorId: a });
    expect(viewOf(room, b).clues!.find((c) => c.authorId === a)).toMatchObject({
      cancelled: false,
      toggledByName: room.getPlayer(a)!.name,
    });
    expect(viewOf(room, room.game!.guesserId).clues).toBeNull();
    lockAll(room);
    const guesserClues = viewOf(room, room.game!.guesserId).clues!;
    expect(guesserClues.every((c) => c.authorName !== undefined && c.toggledByName === undefined)).toBe(true);
    finishGuess(room, 'wrong');
    expect(viewOf(room, room.game!.guesserId).result!.clues.find((c) => c.authorId === a)!.toggledByName).toBe(
      room.getPlayer(a)!.name,
    );
    nextRoundNow(room);
    submitAll(room);
    expect(room.game!.clues.every((c) => c.toggledBy === null)).toBe(true);
    expect(viewOf(room, givers(room)[0]).clues!.every((c) => c.toggledByName === undefined)).toBe(true);
  });

  it('every giver is required', () => {
    const room = solo({ players: 6 });
    expect(viewOf(room, 'p1').participants.every((p) => p.required)).toBe(true);
  });
});

describe('SOLO secrecy', () => {
  function views(room: InterferenceRoom, ids: string[]): Record<string, InterferenceGameView> {
    return Object.fromEntries(ids.map((id) => [id, viewOf(room, id)]));
  }

  it('no role or destructive id reaches anyone but the destructive clue giver before the result, in every phase and role', () => {
    const room = solo({ players: 7, settings: { turnsPerPlayer: 1 } });
    room.addPlayer('p9', 'Late', 'sock9');
    const everyone = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p9'];
    const destructiveIds = destructive(room);
    const guesserId = room.game!.guesserId;

    const checkHidden = (phase: InterferencePhase) => {
      expect(room.phase).toBe(phase);
      for (const [id, view] of Object.entries(views(room, everyone))) {
        expect(view.isDestructive).toBe(destructiveIds.includes(id));
        expect(view.result).toBeNull();
        const json = JSON.stringify(view);
        expect(json).not.toContain('destructiveIds');
        expect(json).not.toContain('playerDeltas');
        if (!destructiveIds.includes(id)) expect(json).not.toContain('"isDestructive":true');
        expect(view.destructiveCount).toBe(destructiveIds.length);
        expect(view.participants.map((p) => p.playerId)).toEqual(givers(room));
      }
      const spectator = viewOf(room, 'p9');
      expect(spectator.myRole).toBe(InterferenceRole.SPECTATOR);
      expect(spectator.secretWord).toBeNull();
      expect(spectator.clues).toBeNull();
      expect(viewOf(room, guesserId).myRole).toBe(InterferenceRole.GUESSER);
    };

    checkHidden(InterferencePhase.CLUING);
    submitAll(room);
    checkHidden(InterferencePhase.REVIEW);
    lockReview(room);
    checkHidden(InterferencePhase.GUESSING);
    for (const clue of viewOf(room, guesserId).clues!) expect(Object.keys(clue).sort()).toEqual(['cancelled', 'text']);

    finishGuess(room, 'wrong');
    const revealed = views(room, everyone);
    for (const view of Object.values(revealed)) {
      expect(view.isDestructive).toBe(false);
      expect(view.result!.destructiveIds).toEqual(destructiveIds);
    }

    while (room.phase !== InterferencePhase.GAME_OVER) {
      nextRoundNow(room);
      if (room.phase === InterferencePhase.GAME_OVER) break;
      playRound(room, 'timeout');
    }
    for (const view of Object.values(views(room, everyone))) {
      expect(view.isDestructive).toBe(false);
      expect(view.result!.destructiveIds).toEqual(room.game!.destructiveIds);
    }
  });

  it('the guesser clue list is sorted by text, so destructive clues cannot be told apart by order', () => {
    const room = solo({ players: 7 });
    const texts = ['mangox', 'applex', 'zebrax', 'kiwix', 'figx', 'limex'];
    givers(room).forEach((playerId, i) => room.submitClue({ playerId, text: texts[i] }));
    lockReview(room);
    const clues = viewOf(room, room.game!.guesserId).clues!;
    expect(clues.map((c) => c.text)).toEqual([...texts].sort());
  });

  it('with clue authors shown the guesser sees author fields and still no role', () => {
    const room = solo({ players: 5, settings: { showClueAuthors: true } });
    submitAll(room);
    lockReview(room);
    for (const clue of viewOf(room, room.game!.guesserId).clues!) {
      expect(Object.keys(clue).sort()).toEqual(['authorId', 'authorName', 'authorTeam', 'cancelled', 'text']);
      expect(clue.authorTeam).toBeNull();
    }
  });

  it('clue validation errors read the same for every role', () => {
    const room = solo({ players: 5 });
    const word = room.game!.word;
    const errors = givers(room).map((playerId) => room.submitClue({ playerId, text: word }));
    expect(new Set(errors).size).toBe(1);
  });
});

describe('SOLO scoring', () => {
  function deltasAfter(room: InterferenceRoom, plan: Plan) {
    playRound(room, plan);
    return room.game!.playerDeltas;
  }

  it('correct: guesser +3, constructive givers +2, destructive clue givers 0', () => {
    const room = solo({ players: 6 });
    const deltas = deltasAfter(room, 'correct');
    expect(deltas[room.game!.guesserId]).toBe(SOLO_POINTS.correctGuesser);
    for (const id of constructive(room)) expect(deltas[id]).toBe(SOLO_POINTS.correctConstructive);
    for (const id of destructive(room)) expect(deltas[id]).toBe(0);
    expect(viewOf(room, 'p1').result!.outcome).toBe(RoundOutcome.CORRECT);
  });

  it('wrong: destructive clue givers +2, everyone else 0', () => {
    const room = solo({ players: 6 });
    const deltas = deltasAfter(room, 'wrong');
    expect(deltas[room.game!.guesserId]).toBe(0);
    for (const id of constructive(room)) expect(deltas[id]).toBe(0);
    for (const id of destructive(room)) expect(deltas[id]).toBe(SOLO_POINTS.wrongDestructive);
  });

  it('timeout: nobody scores, the guesser included', () => {
    const room = solo({ players: 6 });
    const deltas = deltasAfter(room, 'timeout');
    expect(deltas[room.game!.guesserId]).toBe(0);
    for (const id of givers(room)) expect(deltas[id]).toBe(0);
    expect(viewOf(room, 'p1').result!.outcome).toBe(RoundOutcome.TIMEOUT);
  });

  it('guess timer expiry with the guesser online is a timeout that scores nothing', () => {
    vi.useFakeTimers();
    const room = solo({ players: 5, settings: { guessTimerSeconds: 20 } });
    submitAll(room);
    lockReview(room);
    vi.advanceTimersByTime(20_000);
    expect(room.phase).toBe(InterferencePhase.ROUND_RESULT);
    const result = viewOf(room, 'p1').result!;
    expect(result.outcome).toBe(RoundOutcome.TIMEOUT);
    expect(Object.values(result.playerDeltas).every((d) => d === 0)).toBe(true);
    expect(result.playerDeltas[room.game!.guesserId]).toBe(0);
  });

  it('void (guesser removed): nobody scores', () => {
    const room = solo({ players: 5 });
    submitAll(room);
    room.removePlayer(room.game!.guesserId);
    const result = viewOf(room, givers(room)[0]).result!;
    expect(result.outcome).toBe(RoundOutcome.VOID);
    expect(result.voidReason).toBe(VoidReason.GUESSER_REMOVED);
    expect(Object.values(result.playerDeltas).every((d) => d === 0)).toBe(true);
  });

  it('no clue, no points: a constructive giver on a correct guess and a destructive clue giver on a wrong guess', () => {
    vi.useFakeTimers();
    const room = solo({ players: 7, settings: { clueTimerSeconds: 30, turnsPerPlayer: 1 } });
    const silentConstructive = constructive(room)[0];
    const silentDestructive = destructive(room)[0];
    submitAll(
      room,
      givers(room).filter((id) => id !== silentConstructive),
    );
    vi.advanceTimersByTime(30_000);
    finishGuess(room, 'correct');
    expect(room.game!.playerDeltas[silentConstructive]).toBe(0);
    expect(
      constructive(room).filter((id) => room.game!.playerDeltas[id] === SOLO_POINTS.correctConstructive),
    ).toHaveLength(constructive(room).length - 1);
    expect(silentDestructive).toBeDefined();

    nextRoundNow(room);
    const quietDestructive = destructive(room)[0];
    submitAll(
      room,
      givers(room).filter((id) => id !== quietDestructive),
    );
    vi.advanceTimersByTime(30_000);
    finishGuess(room, 'wrong');
    expect(room.game!.playerDeltas[quietDestructive]).toBe(0);
    for (const id of destructive(room).filter((s) => s !== quietDestructive)) {
      expect(room.game!.playerDeltas[id]).toBe(SOLO_POINTS.wrongDestructive);
    }
  });

  it('a destructive clue giver who left scores nothing on a wrong guess, and the shown count stays as dealt', () => {
    const room = solo({ players: 7 });
    submitAll(room);
    const leaver = destructive(room)[0];
    const dealt = room.game!.destructiveCount;
    room.removePlayer(leaver);
    expect(viewOf(room, 'p1').destructiveCount).toBe(dealt);
    expect(room.game!.destructiveIds).toContain(leaver);
    finishGuess(room, 'wrong');
    expect(leaver in room.game!.playerDeltas).toBe(false);
    expect(room.game!.playerScores[leaver]).toBe(0);
  });

  it('standings sort by score then name, and winnerIds lists every tied leader', () => {
    const room = solo({ players: 4, settings: { turnsPerPlayer: 1 } });
    room.game!.playerScores = { p1: 3, p2: 5, p3: 5, p4: 0 };
    room.getPlayer('p3')!.name = 'Ann';
    const view = viewOf(room, 'p1');
    expect(view.standings.map((s) => s.playerId)).toEqual(['p3', 'p2', 'p1', 'p4']);
    while (room.phase !== InterferencePhase.GAME_OVER) {
      playRound(room, 'wrong');
      room.game!.playerScores = { p1: 3, p2: 5, p3: 5, p4: 0 };
      nextRoundNow(room);
    }
    expect(viewOf(room, 'p1').final!.winnerIds.sort()).toEqual(['p2', 'p3']);
  });

  it('standings change only when a round finishes', () => {
    const room = solo({ players: 5 });
    const before = JSON.stringify(viewOf(room, 'p2').standings);
    submitAll(room);
    expect(JSON.stringify(viewOf(room, 'p2').standings)).toBe(before);
    finishGuess(room, 'correct');
    expect(JSON.stringify(viewOf(room, 'p2').standings)).not.toBe(before);
  });

  it('team scores stay empty in SOLO', () => {
    const room = solo();
    playRound(room, 'correct');
    const view = viewOf(room, 'p1');
    expect(view.scores).toEqual([]);
    expect(view.result!.scoreDeltas).toEqual([]);
  });
});

describe('SOLO game length', () => {
  function guessersUntilOver(room: InterferenceRoom): string[] {
    const order: string[] = [];
    while (room.phase !== InterferencePhase.GAME_OVER) {
      order.push(room.game!.guesserId);
      playRound(room, 'timeout');
      nextRoundNow(room);
    }
    return order;
  }

  it('every player guesses turnsPerPlayer times', () => {
    const room = solo({ players: 5, settings: { turnsPerPlayer: 2 } });
    expect(room.game!.totalRounds).toBe(10);
    const order = guessersUntilOver(room);
    expect(order).toHaveLength(10);
    for (let i = 1; i <= 5; i++) expect(order.filter((id) => id === `p${i}`)).toHaveLength(2);
    expect(Object.values(viewOf(room, 'p1').final!.winnerIds)).toHaveLength(5);
  });

  it('a leave shrinks the game by the turns the leaver still owed', () => {
    const room = solo({ players: 5, settings: { turnsPerPlayer: 2 } });
    room.removePlayer('p5');
    expect(room.game!.totalRounds).toBe(8);
    const order = guessersUntilOver(room);
    expect(order).toHaveLength(8);
    expect(order).not.toContain('p5');
  });

  it('a join before the final round adds full turns, a join during the final round adds none', () => {
    const room = solo({ players: 4, settings: { turnsPerPlayer: 1 } });
    room.addPlayer('p8', 'Late', 'sock8');
    expect(room.game!.totalRounds).toBe(4);
    playRound(room, 'timeout');
    nextRoundNow(room);
    expect(room.game!.totalRounds).toBe(5);
    expect(givers(room)).toContain('p8');
    while (!room.isLastRound()) {
      playRound(room, 'timeout');
      nextRoundNow(room);
    }
    room.addPlayer('p9', 'Later', 'sock9');
    playRound(room, 'timeout');
    nextRoundNow(room);
    expect(room.phase).toBe(InterferencePhase.GAME_OVER);
    expect(room.game!.guessTurns.p8).toBe(1);
    expect(room.game!.guessTurns.p9).toBeUndefined();
  });

  function goOffline({ room, playerId }: { room: InterferenceRoom; playerId: string }): void {
    room.getPlayer(playerId)!.connected = false;
    room.reconcile();
  }

  function comeBack({ room, playerId }: { room: InterferenceRoom; playerId: string }): void {
    room.getPlayer(playerId)!.connected = true;
    room.handlePlayerReconnected();
  }

  it('never picks an offline guesser, and ends when no connected player owes a turn', () => {
    const room = solo({ players: 4, settings: { turnsPerPlayer: 1 } });
    goOffline({ room, playerId: 'p2' });
    expect(room.game!.totalRounds).toBe(3);
    const order = guessersUntilOver(room);
    expect(order).toEqual(['p1', 'p3', 'p4']);
    expect(room.game!.guessTurns.p2).toBeUndefined();
    const final = viewOf(room, 'p1');
    expect(final.standings.map((s) => s.playerId)).toContain('p2');
    expect(final.roundNumber).toBe(3);
  });

  it('a player who goes offline during the last result before their turn ends the game on Next', () => {
    const room = solo({ players: 4, settings: { turnsPerPlayer: 1 } });
    for (let i = 0; i < 2; i++) {
      playRound(room, 'timeout');
      nextRoundNow(room);
    }
    playRound(room, 'timeout');
    const owing = room.game!.participantIds.find((id) => !room.game!.guessTurns[id])!;
    expect(room.isLastRound()).toBe(false);
    goOffline({ room, playerId: owing });
    expect(room.isLastRound()).toBe(true);
    expect(viewOf(room, 'p1').isLastRound).toBe(true);
    nextRoundNow(room);
    expect(room.phase).toBe(InterferencePhase.GAME_OVER);
  });

  it('an offline player gets their owed turns back on reconnecting before the game ends', () => {
    const room = solo({ players: 4, settings: { turnsPerPlayer: 1 } });
    goOffline({ room, playerId: 'p2' });
    playRound(room, 'timeout');
    nextRoundNow(room);
    comeBack({ room, playerId: 'p2' });
    expect(room.game!.totalRounds).toBe(4);
    guessersUntilOver(room);
    expect(room.game!.guessTurns.p2).toBe(1);
    expect(room.game!.roundIndex + 1).toBe(4);
  });

  it('a player offline at the start does not add rounds until they reconnect', () => {
    const room = makeRoom({ players: 5, settings: { turnsPerPlayer: 2 } });
    room.getPlayer('p5')!.connected = false;
    room.startGame();
    expect(room.game!.totalRounds).toBe(8);
    expect(givers(room)).toContain('p5');
    comeBack({ room, playerId: 'p5' });
    expect(room.game!.totalRounds).toBe(10);
  });
});

describe('SOLO guesser offline in GUESSING', () => {
  it('timers off: the game waits for the guesser, with no grace and no void', () => {
    vi.useFakeTimers();
    const room = solo({ players: 5, settings: { turnsPerPlayer: 1 } });
    const guesserId = room.game!.guesserId;
    room.getPlayer(guesserId)!.connected = false;
    room.reconcile();
    submitAll(room);
    lockReview(room);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
    expect(room.hasRunningGrace()).toBe(false);
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS * 2);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
    expect(room.game!.guesserId).toBe(guesserId);
  });

  it('a guesser who reconnects later still guesses and scores', () => {
    vi.useFakeTimers();
    const room = solo({ players: 5 });
    const guesserId = room.game!.guesserId;
    submitAll(room);
    lockReview(room);
    room.getPlayer(guesserId)!.connected = false;
    room.reconcile();
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS * 2);
    room.getPlayer(guesserId)!.connected = true;
    room.handlePlayerReconnected();
    expect(room.phase).toBe(InterferencePhase.GUESSING);
    expect(room.submitGuess({ playerId: guesserId, text: room.game!.word })).toBe(true);
    expect(room.game!.playerDeltas[guesserId]).toBe(SOLO_POINTS.correctGuesser);
  });

  it('guess timer expiry with the guesser offline is a timeout: nobody scores, the turn is used', () => {
    vi.useFakeTimers();
    const room = solo({ players: 5, settings: { guessTimerSeconds: 20, turnsPerPlayer: 1 } });
    const guesserId = room.game!.guesserId;
    submitAll(room);
    lockReview(room);
    room.getPlayer(guesserId)!.connected = false;
    room.reconcile();
    vi.advanceTimersByTime(20_000);
    expect(room.phase).toBe(InterferencePhase.ROUND_RESULT);
    expect(room.game!.outcome).toBe(RoundOutcome.TIMEOUT);
    expect(room.game!.voidReason).toBeNull();
    expect(Object.values(room.game!.playerDeltas).every((d) => d === 0)).toBe(true);
    expect(room.game!.guessTurns[guesserId]).toBe(1);
  });

  it('TOGETHER keeps waiting for an offline guesser too (no grace in GUESSING)', () => {
    vi.useFakeTimers();
    const room = makeRoom({ players: 4, settings: { mode: InterferenceMode.TOGETHER } });
    room.startGame();
    const guesserId = room.game!.guesserId;
    submitAll(room);
    lockAll(room);
    room.getPlayer(guesserId)!.connected = false;
    room.reconcile();
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS * 2);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
  });
});

describe('SOLO edges', () => {
  it('four players dropping to three deals no destructive clue givers and a correct guess still scores', () => {
    const room = solo({ players: 4, settings: { turnsPerPlayer: 2 } });
    expect(destructive(room)).toHaveLength(1);
    room.removePlayer('p4');
    playRound(room, 'timeout');
    nextRoundNow(room);
    expect(destructive(room)).toHaveLength(0);
    expect(viewOf(room, 'p1').destructiveCount).toBe(0);
    playRound(room, 'correct');
    const deltas = room.game!.playerDeltas;
    expect(deltas[room.game!.guesserId]).toBe(SOLO_POINTS.correctGuesser);
    for (const id of givers(room)) expect(deltas[id]).toBe(SOLO_POINTS.correctConstructive);
  });

  it('a constructive giver leaving mid round leaves the roles untouched', () => {
    const room = solo({ players: 7 });
    const before = [...destructive(room)];
    room.removePlayer(constructive(room)[0]);
    expect(destructive(room)).toEqual(before);
    expect(room.game!.destructiveCount).toBe(before.length);
  });

  it('a disconnected destructive clue giver keeps the role and gets it back on return', () => {
    const room = solo({ players: 6 });
    const destructiveId = destructive(room)[0];
    room.getPlayer(destructiveId)!.connected = false;
    room.reconcile();
    room.getPlayer(destructiveId)!.connected = true;
    room.handlePlayerReconnected();
    expect(viewOf(room, destructiveId).isDestructive).toBe(true);
  });

  it('Play Again resets totals, turns and roles', () => {
    const room = solo({ players: 4, settings: { turnsPerPlayer: 1 } });
    while (room.phase !== InterferencePhase.GAME_OVER) {
      playRound(room, 'correct');
      nextRoundNow(room);
    }
    expect(Object.values(room.game!.playerScores).some((s) => s > 0)).toBe(true);
    room.startGame();
    expect(Object.values(room.game!.playerScores)).toEqual([0, 0, 0, 0]);
    expect(Object.values(room.game!.guessTurns)).toEqual([1]);
    expect(room.game!.totalRounds).toBe(4);
    expect(room.game!.roundIndex).toBe(0);
  });

  it('authorTeam is null in TOGETHER and SOLO for players who kept a team from a TEAMS lobby', () => {
    for (const mode of [InterferenceMode.TOGETHER, InterferenceMode.SOLO]) {
      const room = makeRoom({ players: 4, settings: { mode: InterferenceMode.TEAMS } });
      ['p1', 'p2', 'p3', 'p4'].forEach((playerId, i) => room.joinTeam({ playerId, team: i % 2 }));
      room.updateSettings({ mode });
      room.startGame();
      submitAll(room);
      if (room.phase === InterferencePhase.REVIEW) lockAll(room);
      const giverView = viewOf(room, givers(room)[0]);
      for (const clue of giverView.clues!) expect(clue.authorTeam).toBeNull();
    }
  });
});

/** What server-core's join by name does for a player who left mid game, then the Interference reconnect hook. */
function rejoin({ room, playerId }: { room: InterferenceRoom; playerId: string }): void {
  const player = room.getPlayer(playerId)!;
  player.removed = false;
  player.connected = true;
  room.handlePlayerReconnected();
}

describe('rejoining mid round after a leave', () => {
  it('TOGETHER: back in review with the controls every giver has, clue kept', () => {
    const room = makeRoom({ players: 4, settings: { mode: InterferenceMode.TOGETHER } });
    room.startGame();
    submitAll(room, givers(room).slice(0, 1));
    const leaver = givers(room)[0];
    room.removePlayer(leaver);
    submitAll(room, givers(room).slice(1));
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    rejoin({ room, playerId: leaver });
    const view = viewOf(room, leaver);
    expect(view.myRole).toBe(InterferenceRole.CLUE_GIVER);
    expect(view.myClue).toBe(SAFE_CLUES[0]);
    expect(view.canToggle).toBe(true);
    expect(view.canLockIn).toBe(true);
  });

  it('TEAMS: an opponent who rejoins in review still cannot toggle or lock in', () => {
    const room = makeRoom({ players: 4, settings: { mode: InterferenceMode.TEAMS, teamCount: 2 } });
    ['p1', 'p2', 'p3', 'p4'].forEach((playerId, i) => room.joinTeam({ playerId, team: i % 2 }));
    room.startGame();
    const guesserTeam = room.game!.guesserTeam;
    const opponent = givers(room).find((id) => room.getPlayer(id)!.team !== guesserTeam)!;
    room.removePlayer(opponent);
    submitAll(
      room,
      givers(room).filter((id) => id !== opponent),
    );
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    rejoin({ room, playerId: opponent });
    const view = viewOf(room, opponent);
    expect(view.myRole).toBe(InterferenceRole.CLUE_GIVER);
    expect(view.canToggle).toBe(false);
    expect(view.canLockIn).toBe(false);
  });

  it('SOLO: a destructive clue giver who leaves and rejoins gets the role back, no review controls, and the turns owed again', () => {
    const room = solo({ players: 6, settings: { turnsPerPlayer: 1 } });
    const destructiveId = destructive(room)[0];
    const total = room.game!.totalRounds;
    room.removePlayer(destructiveId);
    expect(room.game!.totalRounds).toBe(total - 1);
    expect(viewOf(room, 'p1').destructiveCount).toBe(destructive(room).length);
    rejoin({ room, playerId: destructiveId });
    expect(room.game!.totalRounds).toBe(total);
    const view = viewOf(room, destructiveId);
    expect(view.isDestructive).toBe(true);
    expect(view.canToggle).toBe(false);
    expect(view.canLockIn).toBe(false);
    submitAll(room);
    finishGuess(room, 'wrong');
    expect(room.game!.playerDeltas[destructiveId]).toBe(SOLO_POINTS.wrongDestructive);
  });
});

describe('SOLO serialization', () => {
  function roundTrip(room: InterferenceRoom): InterferenceRoom {
    const restored = InterferenceRoom.fromJSON(JSON.parse(JSON.stringify(room.toJSON())));
    rooms.push(restored);
    return restored;
  }

  it('round trips destructive clue givers, totals and turns in every phase', () => {
    const room = solo({ players: 5, settings: { turnsPerPlayer: 1 } });
    const check = () => {
      const restored = roundTrip(room);
      expect(restored.game).toEqual(room.game);
      for (const p of restored.getActivePlayers()) p.connected = true;
      for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) {
        const view = viewOf(room, id);
        expect(restored.getViewFor({ playerId: id })).toEqual(view);
      }
    };
    check();
    submitAll(room);
    check();
    finishGuess(room, 'wrong');
    check();
    while (room.phase !== InterferencePhase.GAME_OVER) {
      nextRoundNow(room);
      if (room.phase !== InterferencePhase.GAME_OVER) playRound(room, 'correct');
    }
    check();
  });

  it('a game persisted before SOLO restores and plays on', () => {
    const room = makeRoom({ players: 4, settings: { mode: InterferenceMode.TOGETHER } });
    room.startGame();
    const json = JSON.parse(JSON.stringify(room.toJSON()));
    for (const field of [
      'destructiveIds',
      'destructiveCount',
      'playerScores',
      'playerDeltas',
      'guessTurns',
      'turnsPerPlayer',
    ]) {
      delete json.game[field];
    }
    delete json.settings.destructiveCount;
    delete json.settings.turnsPerPlayer;
    const restored = InterferenceRoom.fromJSON(json);
    rooms.push(restored);
    expect(restored.settings.turnsPerPlayer).toBe(2);
    expect(restored.getViewFor({ playerId: 'p2' })!.isDestructive).toBe(false);
    for (const p of restored.getActivePlayers()) p.connected = true;
    submitAll(restored);
    lockAll(restored);
    restored.submitGuess({ playerId: restored.game!.guesserId, text: restored.game!.word });
    const result = restored.getViewFor({ playerId: 'p2' })!.result!;
    expect(result.scoreDeltas).toEqual([1]);
    expect(result.destructiveIds).toEqual([]);
  });
});

describe('SOLO regrade', () => {
  it('host only; wrong to correct takes the destructive clue givers +2 back and pays the guesser +3 and constructive givers +2', () => {
    const room = solo({ players: 6 });
    playRound(room, 'wrong');
    const guesserId = room.game!.guesserId;
    for (const id of destructive(room)) expect(room.game!.playerScores[id]).toBe(SOLO_POINTS.wrongDestructive);
    const notHost = givers(room).find((id) => id !== room.hostId)!;
    expect(room.canRegrade({ playerId: notHost })).toBe(false);
    expect(room.regrade({ playerId: notHost, correct: true })).toBe(false);
    expect(room.regrade({ playerId: room.hostId, correct: true })).toBe(true);
    expect(room.game!.playerScores[guesserId]).toBe(SOLO_POINTS.correctGuesser);
    for (const id of constructive(room)) expect(room.game!.playerScores[id]).toBe(SOLO_POINTS.correctConstructive);
    for (const id of destructive(room)) expect(room.game!.playerScores[id]).toBe(0);
    const result = viewOf(room, notHost).result!;
    expect(result.playerDeltas[guesserId]).toBe(SOLO_POINTS.correctGuesser);
    expect(result.regradedByName).toBe(room.getPlayer(room.hostId)!.name);
    const standings = viewOf(room, notHost).standings;
    for (const row of standings) expect(row.score).toBe(room.game!.playerScores[row.playerId]);
  });

  it('a double flip returns to the original points', () => {
    const room = solo({ players: 6 });
    playRound(room, 'correct');
    const before = { ...room.game!.playerScores };
    room.regrade({ playerId: room.hostId, correct: false });
    for (const id of destructive(room)) expect(room.game!.playerScores[id]).toBe(SOLO_POINTS.wrongDestructive);
    expect(room.game!.playerScores[room.game!.guesserId]).toBe(0);
    room.regrade({ playerId: room.hostId, correct: true });
    expect(room.game!.playerScores).toEqual(before);
  });

  it('winners at GAME_OVER come from the regraded points', () => {
    const room = solo({ players: 4, settings: { turnsPerPlayer: 1 } });
    playRound(room, 'wrong');
    const guesserId = room.game!.guesserId;
    room.regrade({ playerId: room.hostId, correct: true });
    while (room.phase !== InterferencePhase.GAME_OVER) {
      nextRoundNow(room);
      if (room.phase !== InterferencePhase.GAME_OVER) playRound(room, 'timeout');
    }
    expect(viewOf(room, 'p1').final!.winnerIds).toEqual([guesserId]);
  });
});

describe('SOLO settings during a game', () => {
  it('changes the length and keeps turns equal when shortened', () => {
    const room = solo({ players: 4, settings: { turnsPerPlayer: 1 } });
    room.updateSettings({ turnsPerPlayer: 3 });
    expect(room.game!.totalRounds).toBe(12);
    room.game!.guessTurns = { p1: 2, p2: 1, p3: 1, p4: 1 };
    room.game!.roundIndex = 4;
    room.updateSettings({ turnsPerPlayer: 1 });
    expect(room.settings.turnsPerPlayer).toBe(2);
    expect(room.game!.totalRounds).toBe(8);
  });

  it('leaves the destructive clue givers of the current round alone', () => {
    const room = solo({ players: 7, settings: { destructiveCount: 1 } });
    const dealt = destructive(room);
    room.updateSettings({ destructiveCount: 3 });
    expect(destructive(room)).toEqual(dealt);
    expect(room.game!.destructiveCount).toBe(1);
  });
});
