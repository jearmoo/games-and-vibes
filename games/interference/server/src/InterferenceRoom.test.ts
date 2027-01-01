import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ClueState,
  InterferenceMode,
  InterferencePhase,
  InterferenceRole,
  RESULT_HOLD_MS,
  RoundOutcome,
  VoidReason,
  type InterferenceSettings,
} from '@games/interference-shared';
import { DISCONNECT_GRACE_MS, InterferenceRoom } from './InterferenceRoom.js';
import { pickWord, wordPool } from './words/wordBank.js';

const rooms: InterferenceRoom[] = [];

function makeRoom({
  players,
  teams,
  settings,
}: {
  players: number;
  teams?: number[];
  settings?: Partial<InterferenceSettings>;
}): InterferenceRoom {
  const room = new InterferenceRoom('ABCD', 'p1');
  for (let i = 1; i <= players; i++) room.addPlayer(`p${i}`, `Player${i}`, `sock${i}`);
  room.updateSettings({ clueTimerSeconds: 0, guessTimerSeconds: 0, ...settings });
  teams?.forEach((team, i) => room.joinTeam({ playerId: `p${i + 1}`, team }));
  rooms.push(room);
  return room;
}

function together({ players = 4, settings }: { players?: number; settings?: Partial<InterferenceSettings> } = {}) {
  const room = makeRoom({ players, settings });
  room.startGame();
  return room;
}

function teamsRoom({ teams, settings }: { teams: number[]; settings?: Partial<InterferenceSettings> }) {
  const teamCount = Math.max(...teams) + 1;
  const room = makeRoom({ players: teams.length, settings: { mode: InterferenceMode.TEAMS, teamCount, ...settings } });
  teams.forEach((team, i) => room.joinTeam({ playerId: `p${i + 1}`, team }));
  room.startGame();
  return room;
}

function nonGuessers(room: InterferenceRoom): string[] {
  return room.game!.participantIds;
}

/** Distinct valid clues that can never match the secret word. */
const SAFE_CLUES = ['zephyrx', 'quixotx', 'blorpx', 'wumpusx', 'snarkx', 'grizzx', 'plonkx', 'frobx'];

function submitAll(room: InterferenceRoom, ids: string[] = nonGuessers(room)): void {
  ids.forEach((playerId, i) => room.submitClue({ playerId, text: SAFE_CLUES[i] }));
}

/** Moves past ROUND_RESULT as if the result hold had already run out. */
function nextRoundNow(room: InterferenceRoom): void {
  if (room.game) room.game.resultAt = Date.now() - RESULT_HOLD_MS;
  for (const p of room.getActivePlayers())
    if (room.voteNextRound({ playerId: p.id }) && room.phase !== InterferencePhase.ROUND_RESULT) return;
}

/** Every clue giver votes to lock in. */
function lockAll(room: InterferenceRoom): void {
  for (const playerId of room.game!.participantIds) room.lockIn({ playerId });
}

function playRoundToResult(room: InterferenceRoom, { correct }: { correct: boolean }) {
  const guesserId = room.game!.guesserId;
  if (room.phase === InterferencePhase.CLUING) submitAll(room);
  if (room.phase === InterferencePhase.REVIEW) {
    lockAll(room);
  }
  room.submitGuess({ playerId: guesserId, text: correct ? room.game!.word : 'notthewordx' });
}

/** shuffled() keeps its input order with this, so p1 (then the rest in join order) guesses first. */
beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.999999);
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const room of rooms.splice(0)) room.clearTimer();
  vi.useRealTimers();
});

describe('word bank', () => {
  it('never repeats until the pool is exhausted, then refills', () => {
    const categories = ['animals'];
    const pool = wordPool({ categories });
    const remaining = pool[0];
    const used = pool.slice(1);
    const first = pickWord({ categories, usedWords: used });
    expect(first.word).toBe(remaining);
    expect(new Set(first.usedWords)).toEqual(new Set(pool));
    const second = pickWord({ categories, usedWords: first.usedWords });
    expect(pool).toContain(second.word);
    expect(second.usedWords).toEqual([second.word]);
  });

  it('room deals distinct words across rounds', () => {
    const room = together({ players: 3, settings: { rounds: 20, categories: ['animals'] } });
    const words = new Set<string>();
    for (let i = 0; i < 20; i++) {
      words.add(room.game!.word);
      playRoundToResult(room, { correct: false });
      nextRoundNow(room);
    }
    expect(words.size).toBe(20);
    expect(room.phase).toBe(InterferencePhase.GAME_OVER);
  });
});

describe('lobby', () => {
  it('clamps settings and ignores unknown categories', () => {
    const room = makeRoom({ players: 3 });
    room.updateSettings({ rounds: 999, teamCount: 1, clueTimerSeconds: 3, guessTimerSeconds: 0, categories: ['nope'] });
    expect(room.settings.rounds).toBe(30);
    expect(room.settings.teamCount).toBe(2);
    expect(room.settings.clueTimerSeconds).toBe(15);
    expect(room.settings.guessTimerSeconds).toBe(0);
    expect(room.settings.categories.length).toBe(10);
    room.updateSettings({ categories: ['food', 'nope'] });
    expect(room.settings.categories).toEqual(['food']);
  });

  it('lowering teamCount unassigns players on removed teams', () => {
    const room = makeRoom({ players: 3, settings: { mode: InterferenceMode.TEAMS, teamCount: 3 }, teams: [0, 1, 2] });
    const { teamsChanged } = room.updateSettings({ teamCount: 2 });
    expect(teamsChanged).toBe(true);
    expect(room.getPlayer('p3')!.team).toBeNull();
  });

  it('validates start conditions', () => {
    expect(makeRoom({ players: 2 }).canStart()).toMatch(/at least 3/);
    expect(makeRoom({ players: 3 }).canStart()).toBeNull();
    const teams = makeRoom({ players: 4, settings: { mode: InterferenceMode.TEAMS }, teams: [0, 0, 1] });
    expect(teams.canStart()).toMatch(/join a team/);
    teams.joinTeam({ playerId: 'p4', team: 0 });
    expect(teams.canStart()).toMatch(/at least 2/);
    teams.joinTeam({ playerId: 'p4', team: 1 });
    expect(teams.canStart()).toBeNull();
    expect(teams.joinTeam({ playerId: 'p4', team: 5 })).toBe(false);
  });
});

describe('TOGETHER mode', () => {
  it('starts CLUING with the guesser hidden from the word', () => {
    const room = together();
    expect(room.phase).toBe(InterferencePhase.CLUING);
    const guesserView = room.getViewFor({ playerId: room.game!.guesserId })!;
    expect(guesserView.myRole).toBe(InterferenceRole.GUESSER);
    expect(guesserView.secretWord).toBeNull();
    const giverView = room.getViewFor({ playerId: nonGuessers(room)[0] })!;
    expect(giverView.secretWord).toBe(room.game!.word);
    expect(giverView.participants.every((p) => p.required)).toBe(true);
  });

  it('requires every non guesser and allows replacing a clue', () => {
    const room = together();
    const [a, b, c] = nonGuessers(room);
    room.submitClue({ playerId: a, text: 'firstx' });
    room.submitClue({ playerId: a, text: 'secondx' });
    room.submitClue({ playerId: b, text: 'thirdx' });
    expect(room.phase).toBe(InterferencePhase.CLUING);
    expect(room.game!.clues.find((cl) => cl.authorId === a)!.text).toBe('secondx');
    expect(room.skipClue({ playerId: c })).toBe(false);
    room.submitClue({ playerId: c, text: 'fourthx' });
    expect(room.phase).toBe(InterferencePhase.REVIEW);
  });

  it('returns validation errors and ignores the guesser', () => {
    const room = together();
    const word = room.game!.word;
    expect(room.submitClue({ playerId: nonGuessers(room)[0], text: ` ${word.toUpperCase()} ` })).toMatch(/secret word/);
    expect(room.submitClue({ playerId: room.game!.guesserId, text: 'hellox' })).toBeNull();
    expect(room.game!.clues).toHaveLength(0);
  });

  it('pre cancels duplicates and plural pairs and lets any non guesser toggle and lock', () => {
    const room = together({ players: 6 });
    const [a, b, c, d, e] = nonGuessers(room);
    room.submitClue({ playerId: a, text: 'Stripe' });
    room.submitClue({ playerId: b, text: ' stripe' });
    room.submitClue({ playerId: c, text: 'stripes' });
    room.submitClue({ playerId: d, text: 'savannahx' });
    room.submitClue({ playerId: e, text: 'zebrax' });
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    const cancelled = Object.fromEntries(room.game!.clues.map((cl) => [cl.authorId, cl.cancelled]));
    expect(cancelled).toEqual({ [a]: true, [b]: true, [c]: true, [d]: false, [e]: false });
    expect(room.getViewFor({ playerId: d })!.canToggle).toBe(true);

    const guesserId = room.game!.guesserId;
    expect(room.toggleClue({ playerId: guesserId, authorId: c })).toBe(false);
    expect(room.toggleClue({ playerId: d, authorId: c })).toBe(true);
    expect(room.game!.clues.find((cl) => cl.authorId === c)!.cancelled).toBe(false);

    const guesserReview = room.getViewFor({ playerId: guesserId })!;
    expect(guesserReview.clues).toBeNull();
    expect(guesserReview.clueCount).toBe(5);
    expect(guesserReview.canToggle).toBe(false);
    lockAll(room);
    expect(room.phase).toBe(InterferencePhase.GUESSING);

    const guessing = room.getViewFor({ playerId: guesserId })!;
    expect(guessing.clues).toEqual([
      { text: 'savannahx', cancelled: false },
      { text: 'stripes', cancelled: false },
      { text: 'zebrax', cancelled: false },
    ]);
    expect(guessing.canGuess).toBe(true);
    expect(room.getViewFor({ playerId: a })!.clues).toHaveLength(5);
  });

  it('locks in once half of the connected clue givers vote; the guesser has no vote, even as host', () => {
    const room = together({ players: 6 });
    submitAll(room);
    const [a, b, c] = nonGuessers(room);
    expect(room.game!.guesserId).toBe(room.hostId);
    expect(room.lockIn({ playerId: room.hostId })).toBe(false);
    expect(room.lockIn({ playerId: a })).toBe(true);
    expect(room.lockIn({ playerId: a })).toBe(false);
    expect(room.lockIn({ playerId: b })).toBe(true);
    expect(room.lockIn({ playerId: b, ready: false })).toBe(true);
    expect(room.getViewFor({ playerId: a })!.stepVote).toEqual({ votes: 1, needed: 3, canVote: true, voted: true });
    expect(room.getViewFor({ playerId: room.hostId })!.stepVote).toMatchObject({ canVote: false, votes: 1 });
    room.lockIn({ playerId: b });
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    room.lockIn({ playerId: c });
    expect(room.phase).toBe(InterferencePhase.GUESSING);
    expect(room.getViewFor({ playerId: a })!.stepVote).toBeNull();
  });

  it('exactly half is enough', () => {
    const room = together({ players: 5 });
    submitAll(room);
    const [a, b] = nonGuessers(room);
    room.lockIn({ playerId: a });
    expect(room.getViewFor({ playerId: a })!.stepVote).toMatchObject({ votes: 1, needed: 2 });
    room.lockIn({ playerId: b });
    expect(room.phase).toBe(InterferencePhase.GUESSING);
  });

  it('a disconnect that settles the vote locks in only after the grace, and a reconnect calls it off', () => {
    vi.useFakeTimers();
    const room = together({ players: 6 });
    submitAll(room);
    const [a, b, c] = nonGuessers(room);
    room.lockIn({ playerId: a });
    room.lockIn({ playerId: b });
    room.getPlayer(c)!.connected = false;
    room.reconcile();
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS - 1);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    room.getPlayer(c)!.connected = true;
    room.handlePlayerReconnected();
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS * 2);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    room.getPlayer(c)!.connected = false;
    room.reconcile();
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
  });

  it('sorts guesser clues and shows authors only when enabled', () => {
    const room = together({ settings: { showClueAuthors: true } });
    const [a, b, c] = nonGuessers(room);
    room.submitClue({ playerId: a, text: 'Mango' });
    room.submitClue({ playerId: b, text: 'apple' });
    room.submitClue({ playerId: c, text: 'kiwi' });
    lockAll(room);
    const clues = room.getViewFor({ playerId: room.game!.guesserId })!.clues!;
    expect(clues.map((cl) => cl.text)).toEqual(['apple', 'kiwi', 'Mango']);
    expect(clues[0].authorId).toBe(b);
    expect(clues[0].authorName).toBe(room.getPlayer(b)!.name);
  });

  it('lists near matches together for the clue givers in review', () => {
    const room = together({ players: 5 });
    const [a, b, c, d] = nonGuessers(room);
    room.submitClue({ playerId: a, text: 'snarkx' });
    room.submitClue({ playerId: b, text: 'blorpx' });
    room.submitClue({ playerId: c, text: 'plonkx' });
    room.submitClue({ playerId: d, text: 'Grizzsnarkx' });
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    const clues = room.getViewFor({ playerId: a })!.clues!;
    expect(clues.map((cl) => cl.text)).toEqual(['blorpx', 'Grizzsnarkx', 'snarkx', 'plonkx']);
    expect(clues.every((cl) => !cl.cancelled)).toBe(true);
  });

  it('scores a normalized correct guess, a wrong guess, and a timeout', () => {
    const room = together({ settings: { rounds: 3 } });
    submitAll(room);
    lockAll(room);
    room.submitGuess({ playerId: room.game!.guesserId, text: `  ${room.game!.word.toUpperCase()} ` });
    expect(room.game!.outcome).toBe(RoundOutcome.CORRECT);
    expect(room.game!.scores).toEqual([1]);
    const result = room.getViewFor({ playerId: room.game!.guesserId })!;
    expect(result.secretWord).toBe(room.game!.word);
    expect(result.result!.scoreDeltas).toEqual([1]);

    nextRoundNow(room);
    playRoundToResult(room, { correct: false });
    expect(room.game!.outcome).toBe(RoundOutcome.WRONG);
    expect(room.game!.scores).toEqual([1]);

    nextRoundNow(room);
    submitAll(room);
    lockAll(room);
    expect(room.submitGuess({ playerId: nonGuessers(room)[0], text: room.game!.word })).toBe(false);
    expect(room.handleTimerExpired()).toBe(true);
    expect(room.game!.outcome).toBe(RoundOutcome.TIMEOUT);
    expect(room.game!.scoreDeltas).toEqual([0]);
    expect(room.isLastRound()).toBe(true);
    nextRoundNow(room);
    expect(room.phase).toBe(InterferencePhase.GAME_OVER);
    const final = room.getViewFor({ playerId: 'p1' })!.final!;
    expect(final.scores).toEqual([1]);
    expect(final.rating).toBe('Mostly Static');
    expect(final.winningTeams).toEqual([]);
  });

  it('rotates the guesser through every player and skips removed players', () => {
    const room = together({ players: 3, settings: { rounds: 6 } });
    const order: string[] = [];
    for (let i = 0; i < 3; i++) {
      order.push(room.game!.guesserId);
      playRoundToResult(room, { correct: true });
      nextRoundNow(room);
    }
    expect(order).toEqual(['p1', 'p2', 'p3']);
    // p1 guesses round 4; remove p2 so the rotation only has p1 and p3
    room.removePlayer('p2');
    expect(room.getPlayer('p2')!.removed).toBe(true);
    const guessers = new Set<string>();
    for (let i = 0; i < 3; i++) {
      guessers.add(room.game!.guesserId);
      playRoundToResult(room, { correct: true });
      nextRoundNow(room);
    }
    expect(guessers).toEqual(new Set(['p1', 'p3']));
  });

  it('gives the top rating for a perfect game', () => {
    const room = together({ players: 3, settings: { rounds: 2 } });
    playRoundToResult(room, { correct: true });
    nextRoundNow(room);
    playRoundToResult(room, { correct: true });
    nextRoundNow(room);
    expect(room.getViewFor({ playerId: 'p1' })!.final!.rating).toBe('Perfect Signal');
  });
});

describe('TEAMS mode', () => {
  it('rotates across teams, then players within a team', () => {
    const room = teamsRoom({ teams: [0, 0, 1, 1], settings: { turnsPerTeam: 2 } });
    expect(room.game!.totalRounds).toBe(4);
    const order: string[] = [];
    for (let i = 0; i < 4; i++) {
      order.push(room.game!.guesserId);
      playRoundToResult(room, { correct: true });
      nextRoundNow(room);
    }
    expect(order).toEqual(['p1', 'p3', 'p2', 'p4']);
    expect(room.phase).toBe(InterferencePhase.GAME_OVER);
  });

  it('requires teammates and lets opponents submit or skip', () => {
    const room = teamsRoom({ teams: [0, 0, 0, 1, 1] });
    expect(room.game!.guesserId).toBe('p1');
    const view = room.getViewFor({ playerId: 'p2' })!;
    expect(view.participants.filter((p) => p.required).map((p) => p.playerId)).toEqual(['p2', 'p3']);
    expect(room.skipClue({ playerId: 'p2' })).toBe(false);
    room.submitClue({ playerId: 'p2', text: 'alphax' });
    room.submitClue({ playerId: 'p3', text: 'betax' });
    expect(room.phase).toBe(InterferencePhase.CLUING);
    room.submitClue({ playerId: 'p4', text: 'alphax' });
    expect(room.skipClue({ playerId: 'p5' })).toBe(true);
    expect(room.getViewFor({ playerId: 'p5' })!.myClueState).toBe(ClueState.SKIPPED);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    // opponent clue cancels the teammate clue
    expect(room.game!.clues.filter((c) => c.cancelled).map((c) => c.authorId)).toEqual(['p2', 'p4']);
  });

  it('only the guesser team toggles and locks in; opponents watch', () => {
    const room = teamsRoom({ teams: [0, 0, 1, 1] });
    room.submitClue({ playerId: 'p2', text: 'alphax' });
    room.submitClue({ playerId: 'p3', text: 'betax' });
    room.skipClue({ playerId: 'p4' });
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    const opponentView = room.getViewFor({ playerId: 'p3' })!;
    expect(opponentView.canToggle).toBe(false);
    expect(opponentView.clues).toHaveLength(2);
    expect(room.toggleClue({ playerId: 'p3', authorId: 'p2' })).toBe(false);
    expect(room.toggleClue({ playerId: 'p4', authorId: 'p3' })).toBe(false);
    expect(room.game!.clues.every((c) => !c.cancelled)).toBe(true);
    expect(room.getViewFor({ playerId: 'p2' })!.canToggle).toBe(true);
    expect(room.toggleClue({ playerId: 'p2', authorId: 'p3' })).toBe(true);
    expect(room.game!.clues.find((c) => c.authorId === 'p3')!.cancelled).toBe(true);
    expect(room.getViewFor({ playerId: 'p3' })!.canLockIn).toBe(false);
    expect(room.lockIn({ playerId: 'p3' })).toBe(false);
    expect(room.lockIn({ playerId: 'p2' })).toBe(true);
  });

  it('a host on an opposing team has no vote to lock in', () => {
    const room = teamsRoom({ teams: [1, 0, 0, 1] });
    expect(room.game!.guesserTeam).toBe(0);
    expect(room.game!.guesserId).toBe('p2');
    room.submitClue({ playerId: 'p3', text: 'alphax' });
    room.skipClue({ playerId: 'p1' });
    room.skipClue({ playerId: 'p4' });
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    expect(room.getViewFor({ playerId: 'p1' })!.canToggle).toBe(false);
    expect(room.getViewFor({ playerId: 'p1' })!.canLockIn).toBe(false);
    expect(room.lockIn({ playerId: 'p4' })).toBe(false);
    expect(room.lockIn({ playerId: 'p1' })).toBe(false);
    expect(room.lockIn({ playerId: 'p3' })).toBe(true);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
  });

  it('opens lock in to everyone when the guesser team has no connected participant', () => {
    const room = teamsRoom({ teams: [0, 0, 1, 1] });
    room.submitClue({ playerId: 'p2', text: 'alphax' });
    room.submitClue({ playerId: 'p3', text: 'betax' });
    room.skipClue({ playerId: 'p4' });
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    room.getPlayer('p2')!.connected = false;
    room.reconcile();
    expect(room.lockIn({ playerId: 'p3' })).toBe(true);
  });

  it('scores correct, wrong, and timeout with two teams', () => {
    const room = teamsRoom({ teams: [0, 0, 1, 1], settings: { turnsPerTeam: 2 } });
    playRoundToResult(room, { correct: true });
    expect(room.game!.scores).toEqual([1, 0]);
    nextRoundNow(room);
    playRoundToResult(room, { correct: false });
    expect(room.game!.scoreDeltas).toEqual([1, 0]);
    expect(room.game!.scores).toEqual([2, 0]);
    nextRoundNow(room);
    submitAll(room);
    lockAll(room);
    room.handleTimerExpired();
    expect(room.game!.outcome).toBe(RoundOutcome.TIMEOUT);
    expect(room.game!.scoreDeltas).toEqual([0, 0]);
    expect(room.game!.scores).toEqual([2, 0]);
    nextRoundNow(room);
    playRoundToResult(room, { correct: true });
    nextRoundNow(room);
    const final = room.getViewFor({ playerId: 'p1' })!.final!;
    expect(final.scores).toEqual([2, 1]);
    expect(final.winningTeams).toEqual([0]);
    expect(final.rating).toBeNull();
  });

  it('a wrong guess gives every other team a point with three teams, ties allowed', () => {
    const room = teamsRoom({ teams: [0, 0, 1, 1, 2, 2], settings: { turnsPerTeam: 1 } });
    expect(room.game!.guesserTeam).toBe(0);
    playRoundToResult(room, { correct: false });
    expect(room.game!.scores).toEqual([0, 1, 1]);
    nextRoundNow(room);
    expect(room.game!.guesserTeam).toBe(1);
    playRoundToResult(room, { correct: true });
    nextRoundNow(room);
    expect(room.game!.guesserTeam).toBe(2);
    playRoundToResult(room, { correct: false });
    expect(room.game!.scores).toEqual([1, 3, 1]);
    nextRoundNow(room);
    expect(room.getViewFor({ playerId: 'p1' })!.final!.winningTeams).toEqual([1]);
  });

  it('reports tied winners', () => {
    const room = teamsRoom({ teams: [0, 0, 1, 1], settings: { turnsPerTeam: 1 } });
    playRoundToResult(room, { correct: true });
    nextRoundNow(room);
    playRoundToResult(room, { correct: true });
    nextRoundNow(room);
    expect(room.getViewFor({ playerId: 'p1' })!.final!.winningTeams).toEqual([0, 1]);
  });

  it('mid game joiner goes to the smallest team as a spectator until next round', () => {
    const room = teamsRoom({ teams: [0, 0, 0, 1, 1] });
    room.addPlayer('p6', 'Late', 'sock6');
    expect(room.handleMidGameJoin({ playerId: 'p6' })).toBe(true);
    expect(room.getPlayer('p6')!.team).toBe(1);
    const view = room.getViewFor({ playerId: 'p6' })!;
    expect(view.myRole).toBe(InterferenceRole.SPECTATOR);
    expect(view.secretWord).toBeNull();
    expect(view.clues).toBeNull();
    room.handleTimerExpired();
    expect(room.getViewFor({ playerId: 'p6' })!.clues).toBeNull();
    expect(room.getViewFor({ playerId: 'p6' })!.secretWord).toBeNull();
    expect(room.submitClue({ playerId: 'p6', text: 'latex' })).toBeNull();
    expect(room.game!.clues).toHaveLength(0);
    playRoundToResult(room, { correct: true });
    nextRoundNow(room);
    expect(room.game!.participantIds).toContain('p6');
  });
});

describe('timers', () => {
  it('clue timer expiry moves to REVIEW and notifies', () => {
    vi.useFakeTimers();
    const room = together({ settings: { clueTimerSeconds: 30 } });
    const notify = vi.fn();
    room.attach({ onStateChanged: notify });
    expect(room.game!.timerEnd).toBe(Date.now() + 30_000);
    room.submitClue({ playerId: nonGuessers(room)[0], text: 'alphax' });
    vi.advanceTimersByTime(30_000);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    expect(room.game!.timerEnd).toBeNull();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('guess timer expiry is a timeout and scores nothing', () => {
    vi.useFakeTimers();
    const room = together({ settings: { guessTimerSeconds: 20 } });
    submitAll(room);
    lockAll(room);
    expect(room.game!.timerSeconds).toBe(20);
    vi.advanceTimersByTime(20_000);
    expect(room.phase).toBe(InterferencePhase.ROUND_RESULT);
    expect(room.game!.outcome).toBe(RoundOutcome.TIMEOUT);
    expect(room.game!.scores).toEqual([0]);
  });

  it('finishing early clears the timer', () => {
    vi.useFakeTimers();
    const room = together({ settings: { clueTimerSeconds: 30, guessTimerSeconds: 20 } });
    submitAll(room);
    expect(room.hasRunningTimer()).toBe(false);
    lockAll(room);
    room.submitGuess({ playerId: room.game!.guesserId, text: 'notthewordx' });
    expect(room.hasRunningTimer()).toBe(false);
  });

  it('restores timers from timerEnd, with a grace period when already expired', () => {
    vi.useFakeTimers();
    const room = together({ settings: { clueTimerSeconds: 60 } });
    vi.advanceTimersByTime(10_000);
    const restored = InterferenceRoom.fromJSON(JSON.parse(JSON.stringify(room.toJSON())));
    rooms.push(restored);
    room.clearTimer();
    for (const p of restored.players.values()) p.connected = true;
    restored.restoreTimer();
    vi.advanceTimersByTime(49_999);
    expect(restored.phase).toBe(InterferencePhase.CLUING);
    vi.advanceTimersByTime(1);
    expect(restored.phase).toBe(InterferencePhase.REVIEW);

    const late = together({ settings: { clueTimerSeconds: 15 } });
    const snapshot = JSON.parse(JSON.stringify(late.toJSON()));
    late.clearTimer();
    vi.advanceTimersByTime(60_000);
    const lateRestored = InterferenceRoom.fromJSON(snapshot);
    rooms.push(lateRestored);
    for (const p of lateRestored.players.values()) p.connected = true;
    lateRestored.restoreTimer();
    vi.advanceTimersByTime(2_999);
    expect(lateRestored.phase).toBe(InterferencePhase.CLUING);
    vi.advanceTimersByTime(1);
    expect(lateRestored.phase).toBe(InterferencePhase.REVIEW);
  });
});

describe('disconnects and removals', () => {
  it('guesser disconnect keeps the round alive through CLUING and REVIEW', () => {
    const room = together();
    const guesserId = room.game!.guesserId;
    room.getPlayer(guesserId)!.connected = false;
    expect(room.reconcile()).toBe(false);
    expect(room.phase).toBe(InterferencePhase.CLUING);
    expect(room.game!.guesserId).toBe(guesserId);
    submitAll(room);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    lockAll(room);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
    expect(room.game!.outcome).toBeNull();
  });

  it('a guesser who reconnects mid GUESSING gets their view and can still guess', () => {
    const room = together();
    const guesserId = room.game!.guesserId;
    submitAll(room);
    lockAll(room);
    room.getPlayer(guesserId)!.connected = false;
    room.reconcile();
    expect(room.phase).toBe(InterferencePhase.GUESSING);
    room.getPlayer(guesserId)!.connected = true;
    const view = room.getViewFor({ playerId: guesserId })!;
    expect(view.myRole).toBe(InterferenceRole.GUESSER);
    expect(view.canGuess).toBe(true);
    expect(view.clues).toHaveLength(3);
    expect(room.submitGuess({ playerId: guesserId, text: room.game!.word })).toBe(true);
    expect(room.game!.outcome).toBe(RoundOutcome.CORRECT);
    expect(room.game!.scores).toEqual([1]);
  });

  it('guess timer resolves a disconnected guesser as a timeout', () => {
    vi.useFakeTimers();
    const room = together({ settings: { guessTimerSeconds: 20 } });
    submitAll(room);
    lockAll(room);
    room.getPlayer(room.game!.guesserId)!.connected = false;
    room.reconcile();
    vi.advanceTimersByTime(20_000);
    expect(room.phase).toBe(InterferencePhase.ROUND_RESULT);
    expect(room.game!.outcome).toBe(RoundOutcome.TIMEOUT);
    expect(room.game!.scores).toEqual([0]);
  });

  it('guesser removal during CLUING voids with no score change', () => {
    const room = together();
    room.removePlayer(room.game!.guesserId);
    expect(room.phase).toBe(InterferencePhase.ROUND_RESULT);
    expect(room.game!.outcome).toBe(RoundOutcome.VOID);
    expect(room.game!.voidReason).toBe(VoidReason.GUESSER_REMOVED);
    expect(room.game!.scores).toEqual([0]);
  });

  it('guesser removal during GUESSING voids and notifies', () => {
    const room = together();
    const notify = vi.fn();
    room.attach({ onStateChanged: notify });
    submitAll(room);
    lockAll(room);
    room.removePlayer(room.game!.guesserId);
    expect(room.game!.voidReason).toBe(VoidReason.GUESSER_REMOVED);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('a pending clue giver disconnecting completes CLUING after the grace', () => {
    vi.useFakeTimers();
    const room = together();
    const notify = vi.fn();
    room.attach({ onStateChanged: notify });
    const [a, b, c] = nonGuessers(room);
    room.submitClue({ playerId: a, text: 'alphax' });
    room.submitClue({ playerId: b, text: 'betax' });
    room.getPlayer(c)!.connected = false;
    room.reconcile();
    expect(room.phase).toBe(InterferencePhase.CLUING);
    expect(room.game!.graceEnd).toBe(Date.now() + DISCONNECT_GRACE_MS);
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS - 1);
    expect(room.phase).toBe(InterferencePhase.CLUING);
    vi.advanceTimersByTime(1);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    expect(room.game!.graceEnd).toBeNull();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('a reload inside the grace keeps CLUING open for that giver', () => {
    vi.useFakeTimers();
    const room = together();
    const [a, b, c] = nonGuessers(room);
    room.submitClue({ playerId: a, text: 'alphax' });
    room.submitClue({ playerId: b, text: 'betax' });
    room.getPlayer(c)!.connected = false;
    room.reconcile();
    vi.advanceTimersByTime(27);
    room.getPlayer(c)!.connected = true;
    room.handlePlayerReconnected();
    expect(room.hasRunningGrace()).toBe(false);
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS * 2);
    expect(room.phase).toBe(InterferencePhase.CLUING);
    room.submitClue({ playerId: c, text: 'gammax' });
    expect(room.phase).toBe(InterferencePhase.REVIEW);
  });

  it('a submission while the only pending giver is away keeps waiting for the grace', () => {
    vi.useFakeTimers();
    const room = together();
    const [a, b, c] = nonGuessers(room);
    room.submitClue({ playerId: a, text: 'alphax' });
    room.getPlayer(c)!.connected = false;
    room.reconcile();
    expect(room.hasRunningGrace()).toBe(false);
    room.submitClue({ playerId: b, text: 'betax' });
    expect(room.phase).toBe(InterferencePhase.CLUING);
    expect(room.hasRunningGrace()).toBe(true);
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
  });

  it('the clue timer completes CLUING at once even during a grace', () => {
    vi.useFakeTimers();
    const room = together({ settings: { clueTimerSeconds: 15 } });
    const [a, , c] = nonGuessers(room);
    vi.advanceTimersByTime(10_000);
    room.submitClue({ playerId: a, text: 'alphax' });
    room.getPlayer(c)!.connected = false;
    room.reconcile();
    vi.advanceTimersByTime(5_000);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    expect(room.hasRunningGrace()).toBe(false);
  });

  it('restores a running grace with at least its full length', () => {
    vi.useFakeTimers();
    const room = together();
    const [a, b, c] = nonGuessers(room);
    room.submitClue({ playerId: a, text: 'alphax' });
    room.submitClue({ playerId: b, text: 'betax' });
    room.getPlayer(c)!.connected = false;
    room.reconcile();
    const restored = InterferenceRoom.fromJSON(JSON.parse(JSON.stringify(room.toJSON())));
    rooms.push(restored);
    room.clearTimer();
    restored.restoreTimer();
    expect(restored.hasRunningGrace()).toBe(true);
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS);
    expect(restored.phase).not.toBe(InterferencePhase.CLUING);
  });

  it('a pending clue giver leaving completes CLUING', () => {
    const room = together();
    const [a, b, c] = nonGuessers(room);
    room.submitClue({ playerId: a, text: 'alphax' });
    room.submitClue({ playerId: b, text: 'betax' });
    room.kickPlayer(c);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    expect(room.getViewFor({ playerId: a })!.participants.map((p) => p.playerId)).toEqual([a, b]);
  });

  it('REVIEW with no connected participant locks in after the grace, a reconnect cancels it', () => {
    vi.useFakeTimers();
    const room = together({ players: 3 });
    submitAll(room);
    const [a, b] = nonGuessers(room);
    room.getPlayer(a)!.connected = false;
    room.getPlayer(b)!.connected = false;
    room.reconcile();
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    vi.advanceTimersByTime(1000);
    room.getPlayer(a)!.connected = true;
    room.handlePlayerReconnected();
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS * 2);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    room.getPlayer(a)!.connected = false;
    room.reconcile();
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
  });

  it('reset to lobby drops removed players and clears the game', () => {
    const room = together();
    room.removePlayer('p4');
    room.resetToLobby();
    expect(room.phase).toBe(InterferencePhase.LOBBY);
    expect(room.game).toBeNull();
    expect(room.getPlayer('p4')).toBeUndefined();
    expect(room.getViewFor({ playerId: 'p1' })).toBeNull();
  });
});

describe('serialization', () => {
  function roundTrip(room: InterferenceRoom): InterferenceRoom {
    const restored = InterferenceRoom.fromJSON(JSON.parse(JSON.stringify(room.toJSON())));
    rooms.push(restored);
    return restored;
  }

  function comparable(room: InterferenceRoom) {
    const json = JSON.parse(JSON.stringify(room.toJSON()));
    json.players = json.players.map((p: Record<string, unknown>) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      removed: p.removed ?? false,
    }));
    return json;
  }

  it('is lossless in every phase of a TEAMS game', () => {
    const room = makeRoom({
      players: 4,
      settings: { mode: InterferenceMode.TEAMS, showClueAuthors: true, categories: ['food'] },
      teams: [0, 0, 1, 1],
    });
    const snapshots: InterferencePhase[] = [];
    const check = () => {
      snapshots.push(room.phase);
      const restored = roundTrip(room);
      expect(comparable(restored)).toEqual(comparable(room));
      const view = room.getViewFor({ playerId: 'p2' });
      for (const p of restored.getActivePlayers()) p.connected = true;
      expect(restored.getViewFor({ playerId: 'p2' })).toEqual(view);
    };
    check();
    room.startGame();
    room.submitClue({ playerId: 'p2', text: 'alphax' });
    check();
    room.submitClue({ playerId: 'p3', text: 'alphax' });
    room.skipClue({ playerId: 'p4' });
    room.toggleClue({ playerId: 'p4', authorId: 'p3' });
    check();
    lockAll(room);
    check();
    room.submitGuess({ playerId: 'p1', text: 'wrongx' });
    check();
    room.removePlayer('p4');
    nextRoundNow(room);
    while (room.phase !== InterferencePhase.GAME_OVER) {
      playRoundToResult(room, { correct: true });
      nextRoundNow(room);
    }
    check();
    expect(snapshots).toEqual([
      InterferencePhase.LOBBY,
      InterferencePhase.CLUING,
      InterferencePhase.REVIEW,
      InterferencePhase.GUESSING,
      InterferencePhase.ROUND_RESULT,
      InterferencePhase.GAME_OVER,
    ]);
  });

  it('keeps used words across round trip', () => {
    const room = together();
    const restored = roundTrip(room);
    expect(restored.usedWords).toEqual(room.usedWords);
    expect(restored.game).toEqual(room.game);
  });
});

describe('mid game leave', () => {
  it('pushes fresh views and drops the leaver from the roster server-core broadcasts', () => {
    const room = together({ players: 4 });
    const onStateChanged = vi.fn();
    room.attach({ onStateChanged });
    room.removePlayer('p1');
    expect(onStateChanged).toHaveBeenCalled();
    expect(room.playerDTOs().map((p) => p.id)).toEqual(['p2', 'p3', 'p4']);
  });

  it('the next game starts without the player who left', () => {
    const room = together({ players: 4, settings: { rounds: 1 } });
    room.attach({ onStateChanged: vi.fn() });
    room.removePlayer('p1');
    expect(room.game!.outcome).toBe(RoundOutcome.VOID);
    nextRoundNow(room);
    expect(room.phase).toBe(InterferencePhase.GAME_OVER);
    expect(room.canStart()).toBeNull();
    room.startGame();
    expect(room.getPlayer('p1')).toBeUndefined();
    expect(room.phase).toBe(InterferencePhase.CLUING);
  });
});

describe('guesser rotation', () => {
  function playRounds({ room, count }: { room: InterferenceRoom; count: number }): string[] {
    const order: string[] = [];
    for (let i = 0; i < count; i++) {
      order.push(room.game!.guesserId);
      playRoundToResult(room, { correct: true });
      nextRoundNow(room);
    }
    return order;
  }

  it('TOGETHER: a leave never skips or repeats anyone', () => {
    const room = together({ players: 4, settings: { rounds: 10 } });
    expect(playRounds({ room, count: 2 })).toEqual(['p1', 'p2']);
    room.removePlayer('p2');
    expect(playRounds({ room, count: 4 })).toEqual(['p3', 'p4', 'p1', 'p3']);
  });

  it('TOGETHER: joiners go to the end of the order', () => {
    const room = together({ players: 3, settings: { rounds: 10 } });
    expect(playRounds({ room, count: 1 })).toEqual(['p1']);
    // round 2 (p2) is already dealt when p9 joins, so p9 queues behind p3, p1 and p2
    room.addPlayer('p9', 'Late', 'sock9');
    expect(playRounds({ room, count: 6 })).toEqual(['p2', 'p3', 'p1', 'p2', 'p9', 'p3']);
  });

  it('TOGETHER: a disconnected player is skipped but keeps their place', () => {
    const room = together({ players: 4, settings: { rounds: 10 } });
    playRoundToResult(room, { correct: true });
    room.getPlayer('p2')!.connected = false;
    nextRoundNow(room);
    expect(room.game!.guesserId).toBe('p3');
    playRoundToResult(room, { correct: true });
    room.getPlayer('p2')!.connected = true;
    nextRoundNow(room);
    expect(playRounds({ room, count: 4 })).toEqual(['p2', 'p4', 'p1', 'p3']);
  });

  it('TEAMS: per team order survives a leave and a join', () => {
    const room = teamsRoom({ teams: [0, 0, 0, 1, 1], settings: { turnsPerTeam: 5 } });
    expect(playRounds({ room, count: 3 })).toEqual(['p1', 'p4', 'p2']);
    playRoundToResult(room, { correct: true });
    room.removePlayer('p3');
    room.addPlayer('p9', 'Late', 'sock9');
    room.handleMidGameJoin({ playerId: 'p9' });
    expect(room.getPlayer('p9')!.team).toBe(0);
    nextRoundNow(room);
    // team 0 was due p3 (removed): p1, p2, then the joiner p9
    expect(playRounds({ room, count: 6 })).toEqual(['p1', 'p4', 'p2', 'p5', 'p9', 'p4']);
  });

  it('serializes the rotation', () => {
    const room = together({ players: 4, settings: { rounds: 10 } });
    playRounds({ room, count: 2 });
    const json = JSON.parse(JSON.stringify(room.toJSON()));
    expect(InterferenceRoom.fromJSON(json).game!.guesserQueues).toEqual(room.game!.guesserQueues);
  });
});

describe('clue giver disconnect with no clues', () => {
  it('does not end CLUING while zero clues exist, then ends a grace after a clue arrives', () => {
    vi.useFakeTimers();
    const room = together({ players: 3 });
    const [a, b] = nonGuessers(room);
    room.getPlayer(a)!.connected = false;
    room.reconcile();
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS * 2);
    expect(room.phase).toBe(InterferencePhase.CLUING);
    room.submitClue({ playerId: b, text: 'alphax' });
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
  });

  it('waits with every giver disconnected and no timer, a kick follows removal rules', () => {
    vi.useFakeTimers();
    const room = together({ players: 3 });
    const [a, b] = nonGuessers(room);
    room.getPlayer(a)!.connected = false;
    room.getPlayer(b)!.connected = false;
    room.reconcile();
    expect(room.phase).toBe(InterferencePhase.CLUING);
    room.kickPlayer(a);
    expect(room.phase).toBe(InterferencePhase.CLUING);
    room.kickPlayer(b);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
  });

  it('the clue timer still ends CLUING with zero clues and the guesser sees an empty list and can guess', () => {
    vi.useFakeTimers();
    const room = together({ players: 3, settings: { clueTimerSeconds: 15 } });
    for (const id of nonGuessers(room)) room.getPlayer(id)!.connected = false;
    room.reconcile();
    expect(room.phase).toBe(InterferencePhase.CLUING);
    vi.advanceTimersByTime(15_000);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
    const view = room.getViewFor({ playerId: room.game!.guesserId })!;
    expect(view.clues).toEqual([]);
    expect(view.canGuess).toBe(true);
    expect(room.submitGuess({ playerId: room.game!.guesserId, text: 'notthewordx' })).toBe(true);
    expect(room.game!.outcome).toBe(RoundOutcome.WRONG);
  });
});

describe('TEAMS scoring with an empty team', () => {
  it('a wrong guess gives no point to a team with no active members', () => {
    const room = teamsRoom({ teams: [0, 0, 1, 1, 2, 2] });
    room.removePlayer('p5');
    room.removePlayer('p6');
    playRoundToResult(room, { correct: false });
    expect(room.game!.scoreDeltas).toEqual([0, 1, 0]);
  });
});

describe('TEAMS start with a teamless offline player', () => {
  it('deals them onto the smallest team so they clue and guess like everyone else', () => {
    const room = makeRoom({ players: 5, settings: { mode: InterferenceMode.TEAMS, teamCount: 2 }, teams: [0, 0, 1] });
    room.getPlayer('p5')!.connected = false;
    room.joinTeam({ playerId: 'p4', team: 1 });
    expect(room.canStart()).toBeNull();
    const { teamsChanged } = room.startGame();
    expect(teamsChanged).toBe(true);
    expect(room.getPlayer('p5')!.team).toBe(0);
    expect(room.game!.guesserQueues[0]).toContain('p5');
    const view = room.getViewFor({ playerId: 'p2' })!;
    expect(view.participants.find((p) => p.playerId === 'p5')!.team).toBe(0);
  });

  it('reports no team change when everyone already has a team, and never assigns in TOGETHER', () => {
    expect(teamsRoom({ teams: [0, 0, 1, 1] }).game!.mode).toBe(InterferenceMode.TEAMS);
    const teams = makeRoom({ players: 4, settings: { mode: InterferenceMode.TEAMS }, teams: [0, 0, 1, 1] });
    expect(teams.startGame()).toEqual({ teamsChanged: false });
    const room = makeRoom({ players: 3 });
    expect(room.startGame()).toEqual({ teamsChanged: false });
    expect([...room.players.values()].map((p) => p.team)).toEqual([null, null, null]);
  });
});

describe('clue author teams', () => {
  function finishedTeamsGame(): InterferenceRoom {
    const room = teamsRoom({ teams: [0, 0, 1, 1], settings: { turnsPerTeam: 1 } });
    while (room.phase !== InterferencePhase.GAME_OVER) {
      playRoundToResult(room, { correct: false });
      nextRoundNow(room);
    }
    return room;
  }

  it('keep the team from submit time when players change teams at GAME_OVER', () => {
    const room = finishedTeamsGame();
    const before = room.getViewFor({ playerId: 'p1' })!.result!.clues;
    expect(before.map((c) => c.authorTeam).sort()).toEqual([0, 0, 1]);
    for (const p of room.players.values()) room.joinTeam({ playerId: p.id, team: p.team === 0 ? 1 : 0 });
    expect(room.getViewFor({ playerId: 'p1' })!.result!.clues).toEqual(before);
  });
});

describe('round result hold', () => {
  function toResult() {
    vi.useFakeTimers();
    const room = together({ players: 3, settings: { rounds: 2 } });
    const onStateChanged = vi.fn();
    room.attach({ onStateChanged });
    playRoundToResult(room, { correct: true });
    expect(room.phase).toBe(InterferencePhase.ROUND_RESULT);
    return { room, onStateChanged };
  }

  it('ignores an early vote: nothing changes, and nothing is queued for later', () => {
    const { room, onStateChanged } = toResult();
    vi.advanceTimersByTime(RESULT_HOLD_MS - 1);
    for (const playerId of ['p1', 'p2', 'p3']) expect(room.voteNextRound({ playerId })).toBe(false);
    vi.advanceTimersByTime(RESULT_HOLD_MS);
    expect(room.phase).toBe(InterferencePhase.ROUND_RESULT);
    expect(room.game!.roundIndex).toBe(0);
    expect(room.game!.stepVotes).toEqual([]);
    expect(onStateChanged).not.toHaveBeenCalled();
  });

  it('advances once at least half of the connected players vote, guesser included, through to game over', () => {
    const { room } = toResult();
    vi.advanceTimersByTime(RESULT_HOLD_MS);
    expect(room.voteNextRound({ playerId: 'p3' })).toBe(true);
    expect(room.phase).toBe(InterferencePhase.ROUND_RESULT);
    expect(room.voteNextRound({ playerId: 'p1' })).toBe(true);
    expect(room.phase).toBe(InterferencePhase.CLUING);
    expect(room.game!.roundIndex).toBe(1);
    playRoundToResult(room, { correct: false });
    expect(room.game!.stepVotes).toEqual([]);
    vi.advanceTimersByTime(RESULT_HOLD_MS);
    room.voteNextRound({ playerId: 'p1' });
    room.voteNextRound({ playerId: 'p2' });
    expect(room.phase).toBe(InterferencePhase.GAME_OVER);
  });

  it('a player leaving settles the vote after the grace', () => {
    const { room } = toResult();
    vi.advanceTimersByTime(RESULT_HOLD_MS);
    room.voteNextRound({ playerId: 'p1' });
    room.removePlayer('p2');
    room.removePlayer('p3');
    expect(room.phase).toBe(InterferencePhase.ROUND_RESULT);
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS);
    expect(room.phase).not.toBe(InterferencePhase.ROUND_RESULT);
  });
});

describe('guesses', () => {
  it.each(['cat!', 'a cat', 'The cat.', 'an  "Cat"', '¡cat?', 'CATS', 'cat’s'])('accepts %j for cat', (text) => {
    const room = together({ players: 3 });
    submitAll(room);
    lockAll(room);
    room.game!.word = 'cat';
    room.submitGuess({ playerId: room.game!.guesserId, text });
    expect(room.game!.outcome).toBe(RoundOutcome.CORRECT);
    expect(room.game!.guess).toBe(text.trim());
  });

  it.each(['a', 'cart', 'ca t', 'acat', 'cat dog'])('rejects %j for cat', (text) => {
    const room = together({ players: 3 });
    submitAll(room);
    lockAll(room);
    room.game!.word = 'cat';
    room.submitGuess({ playerId: room.game!.guesserId, text });
    expect(room.game!.outcome).toBe(RoundOutcome.WRONG);
  });
});

describe('host hand back', () => {
  it('an explicit transfer by the interim host ends the hand back to the original host', () => {
    const room = together({ players: 3 });
    room.getPlayer('p1')!.connected = false;
    room.handOffHost('p2');
    expect(room.hostId).toBe('p2');
    expect(room.transferHost({ playerId: 'p2', targetId: 'p3' })).toBe(true);
    room.getPlayer('p1')!.connected = true;
    expect(room.reclaimHost('p1')).toBe(false);
    expect(room.hostId).toBe('p3');
  });

  it('Interference leaves host moves to server-core, so an interim host leaving keeps the hand back', () => {
    const room = together({ players: 3 });
    room.getPlayer('p1')!.connected = false;
    room.handOffHost('p2');
    room.removePlayer('p2');
    expect(room.hostId).toBe('p2');
    room.handOffHost('p3');
    expect(room.reclaimHost('p1')).toBe(true);
    expect(room.hostId).toBe('p1');
  });
});

describe('InterferenceRoom persistence of kicks and the host hand back', () => {
  it('a restart keeps the hand back for the original host', () => {
    const room = new InterferenceRoom('SEAT', 'h');
    room.addPlayer('h', 'Host', 'sh');
    room.addPlayer('b', 'Bob', 'sb');
    room.getPlayer('h')!.connected = false;
    room.handOffHost('b');

    const json = JSON.parse(JSON.stringify(room.toJSON()));
    expect(json).toMatchObject({ kickedIds: [], hostHandback: { originalHostId: 'h', interimHostId: 'b' } });
    const restored = InterferenceRoom.fromJSON(json);
    expect(restored.reclaimHost('h')).toBe(true);
    expect(restored.hostId).toBe('h');
  });
});

describe('clue retract', () => {
  it('takes a clue back: the giver is pending again and cluing stays open', () => {
    const room = together({ players: 3 });
    expect(room.submitClue({ playerId: 'p2', text: 'zephyrx' })).toBeNull();
    expect(room.retractClue({ playerId: 'p2' })).toBe(true);
    expect(room.game!.clues).toHaveLength(0);
    room.submitClue({ playerId: 'p3', text: 'quixotx' });
    expect(room.phase).toBe(InterferencePhase.CLUING);
    expect(room.getViewFor({ playerId: 'p2' })!.myClueState).toBe(ClueState.PENDING);
    room.submitClue({ playerId: 'p2', text: 'blorpx' });
    expect(room.phase).toBe(InterferencePhase.REVIEW);
  });

  it('is ignored without a clue, for the guesser, and outside CLUING', () => {
    const room = together({ players: 3 });
    expect(room.retractClue({ playerId: 'p2' })).toBe(false);
    expect(room.retractClue({ playerId: room.game!.guesserId })).toBe(false);
    submitAll(room);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    expect(room.retractClue({ playerId: 'p2' })).toBe(false);
    expect(room.game!.clues).toHaveLength(2);
  });

  it('a TEAMS opponent who retracts is pending again, not skipped', () => {
    const room = teamsRoom({ teams: [0, 0, 1, 1] });
    const opponent = nonGuessers(room).find((id) => room.getPlayer(id)!.team !== room.game!.guesserTeam)!;
    room.submitClue({ playerId: opponent, text: 'zephyrx' });
    expect(room.retractClue({ playerId: opponent })).toBe(true);
    const status = room.getViewFor({ playerId: 'p1' })!.participants.find((p) => p.playerId === opponent)!;
    expect(status.clueState).toBe(ClueState.PENDING);
    expect(room.game!.skippedIds).not.toContain(opponent);
  });
});

describe('regrade', () => {
  it('TOGETHER: anyone in the room flips the verdict both ways and the scores follow exactly', () => {
    const room = together({ players: 3, settings: { rounds: 2 } });
    playRoundToResult(room, { correct: false });
    const { guess, resultAt } = room.game!;
    expect(room.game!.scores).toEqual([0]);
    for (const id of ['p1', 'p2', 'p3']) expect(room.canRegrade({ playerId: id })).toBe(true);
    expect(room.regrade({ playerId: 'p3', correct: false })).toBe(false);
    expect(room.regrade({ playerId: 'p3', correct: true })).toBe(true);
    expect(room.game!.outcome).toBe(RoundOutcome.CORRECT);
    expect(room.game!.scores).toEqual([1]);
    expect(room.game!.scoreDeltas).toEqual([1]);
    expect(room.game!.guess).toBe(guess);
    expect(room.game!.resultAt).toBe(resultAt);
    expect(room.game!.roundIndex).toBe(0);
    const view = room.getViewFor({ playerId: 'p2' })!;
    expect(view.canRegrade).toBe(true);
    expect(view.result!.regradedByName).toBe('Player3');
    expect(view.result!.scoreDeltas).toEqual([1]);
    expect(room.regrade({ playerId: 'p2', correct: false })).toBe(true);
    expect(room.game!.scores).toEqual([0]);
    expect(room.getViewFor({ playerId: 'p1' })!.result!.regradedByName).toBe('Player2');
  });

  it('TOGETHER: a removed player cannot regrade, and the next round starts clean', () => {
    const room = together({ players: 4, settings: { rounds: 2 } });
    playRoundToResult(room, { correct: true });
    room.removePlayer('p4');
    expect(room.canRegrade({ playerId: 'p4' })).toBe(false);
    expect(room.regrade({ playerId: 'p4', correct: false })).toBe(false);
    room.regrade({ playerId: 'p2', correct: false });
    nextRoundNow(room);
    expect(room.game!.regradedBy).toBeNull();
    expect(room.canRegrade({ playerId: 'p2' })).toBe(false);
    expect(room.regrade({ playerId: 'p2', correct: true })).toBe(false);
  });

  it('never applies to TIMEOUT or VOID', () => {
    const timeout = together({ players: 3 });
    submitAll(timeout);
    lockAll(timeout);
    timeout.handleTimerExpired();
    expect(timeout.game!.outcome).toBe(RoundOutcome.TIMEOUT);
    expect(timeout.canRegrade({ playerId: 'p2' })).toBe(false);
    expect(timeout.regrade({ playerId: 'p2', correct: true })).toBe(false);
    expect(timeout.game!.scores).toEqual([0]);

    const voided = together({ players: 4 });
    voided.removePlayer(voided.game!.guesserId);
    expect(voided.game!.outcome).toBe(RoundOutcome.VOID);
    expect(voided.regrade({ playerId: 'p2', correct: true })).toBe(false);
    expect(voided.game!.scores).toEqual([0]);
  });

  it('TOGETHER: the final score and rating use the regraded verdict, and GAME_OVER offers no regrade', () => {
    const room = together({ players: 3, settings: { rounds: 1 } });
    playRoundToResult(room, { correct: false });
    room.regrade({ playerId: 'p2', correct: true });
    nextRoundNow(room);
    const view = room.getViewFor({ playerId: 'p1' })!;
    expect(view.final!.scores).toEqual([1]);
    expect(view.final!.rating).toBe('Perfect Signal');
    expect(view.canRegrade).toBe(false);
    expect(room.regrade({ playerId: 'p1', correct: false })).toBe(false);
  });

  it('TEAMS: host only; wrong to correct takes the other teams point back and pays the guessing team', () => {
    const room = teamsRoom({ teams: [0, 0, 1, 1], settings: { turnsPerTeam: 1 } });
    playRoundToResult(room, { correct: false });
    expect(room.game!.scores).toEqual([0, 1]);
    const notHost = nonGuessers(room).find((id) => id !== room.hostId)!;
    expect(room.canRegrade({ playerId: notHost })).toBe(false);
    expect(room.regrade({ playerId: notHost, correct: true })).toBe(false);
    expect(room.regrade({ playerId: room.hostId, correct: true })).toBe(true);
    expect(room.game!.scoreDeltas).toEqual([1, 0]);
    expect(room.game!.scores).toEqual([1, 0]);
    expect(room.regrade({ playerId: room.hostId, correct: false })).toBe(true);
    expect(room.game!.scores).toEqual([0, 1]);
    expect(room.regrade({ playerId: room.hostId, correct: true })).toBe(true);
    nextRoundNow(room);
    playRoundToResult(room, { correct: false });
    expect(room.game!.scores).toEqual([2, 0]);
    nextRoundNow(room);
    const final = room.getViewFor({ playerId: 'p1' })!.final!;
    expect(final.scores).toEqual([2, 0]);
    expect(final.winningTeams).toEqual([0]);
  });

  it('TEAMS: correct to wrong takes the guessing team point back and pays every other team', () => {
    const room = teamsRoom({ teams: [0, 0, 1, 1, 2, 2], settings: { turnsPerTeam: 1 } });
    playRoundToResult(room, { correct: true });
    expect(room.game!.scores).toEqual([1, 0, 0]);
    room.regrade({ playerId: room.hostId, correct: false });
    expect(room.game!.scoreDeltas).toEqual([0, 1, 1]);
    expect(room.game!.scores).toEqual([0, 1, 1]);
  });
});

describe('settings during a game', () => {
  it('keeps mode and team count, and takes the rest', () => {
    const room = teamsRoom({ teams: [0, 0, 1, 1], settings: { turnsPerTeam: 2 } });
    room.updateSettings({
      mode: InterferenceMode.TOGETHER,
      teamCount: 3,
      turnsPerTeam: 3,
      guessTimerSeconds: 90,
      categories: ['food'],
    });
    expect(room.settings).toMatchObject({
      mode: InterferenceMode.TEAMS,
      teamCount: 2,
      turnsPerTeam: 3,
      guessTimerSeconds: 90,
      categories: ['food'],
    });
    expect(room.game!.totalRounds).toBe(6);
    room.updateSettings({ guessTimerSeconds: 0 });
    playRoundToResult(room, { correct: true });
    nextRoundNow(room);
    expect(wordPool({ categories: ['food'] })).toContain(room.game!.word);
  });

  it('never shortens below the rounds already begun', () => {
    const room = together({ settings: { rounds: 10 } });
    playRoundToResult(room, { correct: true });
    nextRoundNow(room);
    room.updateSettings({ rounds: 1 });
    expect(room.settings.rounds).toBe(2);
    playRoundToResult(room, { correct: true });
    nextRoundNow(room);
    expect(room.phase).toBe(InterferencePhase.GAME_OVER);
  });

  it('shortening TEAMS still gives every team the same number of turns', () => {
    const room = teamsRoom({ teams: [0, 0, 1, 1], settings: { turnsPerTeam: 5 } });
    room.updateSettings({ turnsPerTeam: 1 });
    expect(room.game!.totalRounds).toBe(2);
  });

  it('can extend a game from its last result screen', () => {
    const room = together({ settings: { rounds: 1 } });
    playRoundToResult(room, { correct: true });
    room.updateSettings({ rounds: 3 });
    nextRoundNow(room);
    expect(room.phase).toBe(InterferencePhase.CLUING);
  });
});

describe('guessing order', () => {
  it('is shuffled at game start, and everyone still guesses once before anyone repeats', () => {
    vi.mocked(Math.random).mockReturnValue(0);
    const room = together({ players: 4, settings: { rounds: 4 } });
    const order: string[] = [];
    while (room.phase !== InterferencePhase.GAME_OVER) {
      order.push(room.game!.guesserId);
      playRoundToResult(room, { correct: true });
      nextRoundNow(room);
    }
    expect(order).not.toEqual(['p1', 'p2', 'p3', 'p4']);
    expect([...order].sort()).toEqual(['p1', 'p2', 'p3', 'p4']);
  });

  it('TEAMS shuffles which team starts too, and every team still gets the same number of turns', () => {
    vi.mocked(Math.random).mockReturnValue(0);
    const room = teamsRoom({ teams: [0, 0, 1, 1, 2, 2], settings: { turnsPerTeam: 2 } });
    const teams: number[] = [];
    while (room.phase !== InterferencePhase.GAME_OVER) {
      teams.push(room.game!.guesserTeam!);
      playRoundToResult(room, { correct: true });
      nextRoundNow(room);
    }
    expect(teams[0]).not.toBe(0);
    expect(teams.slice(3)).toEqual(teams.slice(0, 3));
    expect([...teams].sort()).toEqual([0, 0, 1, 1, 2, 2]);
  });
});
