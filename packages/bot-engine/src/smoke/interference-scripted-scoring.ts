import assert from 'node:assert/strict';
import {
  InterferenceMode,
  InterferencePhase,
  RESULT_HOLD_MS,
  RoundOutcome,
  SOLO_POINTS,
  normalizeWord,
  destructivesFor,
  validateClue,
  type InterferenceGameView,
  type InterferenceSettings,
} from '@games/interference-shared';
import { INTERFERENCE_CLUE_POOL } from '../strategies/interference.js';
import { ScriptedClient } from './scripted-client.js';

/**
 * Deterministic protocol check for scoring (REQ-8), duplicate pre cancellation and guesser secrecy (REQ-10).
 * The script drives every socket, so it can read the word from a clue giver's own view and hand it to the guesser:
 * that covers the correct guess path with no server help.
 */

type GuessPlan = 'correct' | 'wrong';

export interface ScriptedRoundReport {
  scenario: string;
  round: number;
  outcome: string;
  scoreDeltas: number[];
  scores: number[];
  cancelled: number;
  /** SOLO only: points by player name. */
  playerDeltas?: Record<string, number>;
}

interface ScenarioInput {
  url: string;
  log: (line: string) => void;
}

const WRONG_GUESS = 'zzyzx';

/** Never the secret word, valid for it, and stable across clue givers so duplicates can be planned. */
function cluesFor({ secretWord, count }: { secretWord: string; count: number }): string[] {
  const valid = INTERFERENCE_CLUE_POOL.filter((text) => validateClue({ text, secretWord }) === null);
  return valid.slice(0, count);
}

/** True when the JSON payload carries `word` as a whole string value, case insensitive. */
function payloadMentions({ payload, word }: { payload: unknown; word: string }): boolean {
  return JSON.stringify(payload ?? null)
    .toLowerCase()
    .includes(`"${normalizeWord(word)}"`);
}

async function seatPlayers({ url, count, prefix }: { url: string; count: number; prefix: string }) {
  const clients = Array.from({ length: count }, (_, i) => new ScriptedClient({ url, name: `${prefix} ${i + 1}` }));
  await clients[0].enter({ roomCode: null });
  for (const client of clients.slice(1)) await client.enter({ roomCode: clients[0].roomCode });
  return clients;
}

async function applySettings({ host, settings }: { host: ScriptedClient; settings: Partial<InterferenceSettings> }) {
  const updated = host.next('settings:updated');
  host.socket.emit('settings:update', settings);
  await updated;
}

function viewsAt({ clients, round, phase }: { clients: ScriptedClient[]; round: number; phase: InterferencePhase }) {
  return Promise.all(
    clients.map((client) =>
      client.waitForView({
        description: `${phase} of round ${round}`,
        predicate: (view) => view.roundNumber === round && view.phase === phase,
      }),
    ),
  );
}

/**
 * Plays one round. Two clue givers always submit the same clue so the server pre cancels it: the first two required
 * ones, or in TEAMS the one teammate plus the first opponent. Then the last giver toggles one copy back. Other givers
 * submit unique clues, optional opponents alternate submit and skip. Returns the guesser's ROUND_RESULT view.
 */
async function playRound({
  clients,
  round,
  plan,
  scenario,
}: {
  clients: ScriptedClient[];
  round: number;
  plan: GuessPlan;
  scenario: string;
}): Promise<{ result: InterferenceGameView; report: ScriptedRoundReport }> {
  const cluing = await viewsAt({ clients, round, phase: InterferencePhase.CLUING });
  const guesserId = cluing[0].guesserId;
  const guesser = clients.find((client) => client.playerId === guesserId) as ScriptedClient;
  const givers = clients.filter((client) => client !== guesser);
  const guesserLogStart = guesser.received.length;

  assert.equal(guesser.view?.secretWord, null, `${scenario}: guesser must not see the word in CLUING`);
  const secretWord = givers[0].view?.secretWord as string;
  assert.ok(secretWord, `${scenario}: clue giver must see the word`);
  for (const giver of givers) assert.equal(giver.view?.secretWord, secretWord);

  const required = givers.filter(
    (giver) => giver.view?.participants.find((p) => p.playerId === giver.playerId)?.required,
  );
  const optional = givers.filter((giver) => !required.includes(giver));
  const pool = cluesFor({ secretWord, count: givers.length });
  const submitted: { client: ScriptedClient; text: string }[] = required.map((client, i) => ({
    client,
    text: i < 2 ? pool[0] : pool[i],
  }));
  optional.forEach((client, i) => {
    if (i % 2 === 1) return;
    const copiesTeammate = i === 0 && required.length < 2;
    submitted.push({ client, text: copiesTeammate ? pool[0] : pool[required.length + i] });
  });
  for (const { client, text } of submitted) client.socket.emit('clue:submit', { text });
  optional.forEach((client, i) => {
    if (i % 2 === 1) client.socket.emit('clue:skip');
  });

  const review = await viewsAt({ clients, round, phase: InterferencePhase.REVIEW });
  const guesserReview = review[clients.indexOf(guesser)];
  assert.equal(guesserReview.clues, null, `${scenario}: guesser must not get clues in REVIEW`);
  assert.equal(guesserReview.clueCount, submitted.length);
  const giverReview = givers[0].view as InterferenceGameView;
  const duplicated = pool[0];
  assert.ok(submitted.filter(({ text }) => text === duplicated).length >= 2, `${scenario}: a planned duplicate`);
  for (const clue of giverReview.clues ?? []) {
    assert.equal(clue.cancelled, clue.text === duplicated, `${scenario}: pre cancel of "${clue.text}"`);
  }

  // Only the guessing team may toggle in TEAMS (every giver in TOGETHER).
  // The last required giver restores the first copy of the duplicate.
  const restored = submitted.find(({ text }) => text === duplicated) as { client: ScriptedClient; text: string };
  const toggler = required[required.length - 1];
  assert.ok(toggler.view?.canToggle, `${scenario}: ${toggler.name} can toggle`);
  for (const client of optional)
    assert.equal(client.view?.canToggle, false, `${scenario}: opponent ${client.name} cannot toggle`);
  toggler.socket.emit('review:toggle', { authorId: restored.client.playerId });
  await Promise.all(
    givers.map((giver) =>
      giver.waitForView({
        description: 'toggled clue',
        predicate: (view) =>
          view.clues?.find((clue) => clue.authorId === restored.client.playerId)?.cancelled === false,
      }),
    ),
  );

  const nonHostOpponents = optional.filter((client) => client !== clients[0]);
  const opponentsWithLock = nonHostOpponents.filter((client) => client.view?.canLockIn);
  assert.deepEqual(opponentsWithLock, [], `${scenario}: opponents must not be able to lock in`);
  if (nonHostOpponents.length > 0) nonHostOpponents[0].socket.emit('review:lock');
  const voters = required.filter((client) => client.view?.canLockIn);
  assert.ok(voters.length > 0, `${scenario}: a guesser teammate can vote to lock in`);

  // Everything the guesser socket received before lock in must be free of the word and every clue.
  const beforeLock = guesser.received.slice(guesserLogStart);
  const secrets = [secretWord, ...submitted.map(({ text }) => text)];
  for (const { event, payload } of beforeLock) {
    for (const word of secrets) {
      assert.ok(!payloadMentions({ payload, word }), `${scenario}: guesser got "${word}" in ${event} before lock in`);
    }
  }

  for (const voter of voters) voter.socket.emit('review:lock');
  const guessing = await guesser.waitForView({
    description: `GUESSING of round ${round}`,
    predicate: (view) => view.roundNumber === round && view.phase === InterferencePhase.GUESSING,
  });
  assert.ok(guessing.canGuess);
  const survivors = [...submitted.map(({ text }) => text).filter((text) => text !== duplicated), duplicated];
  assert.deepEqual(
    (guessing.clues ?? []).map((clue) => clue.text),
    [...survivors].sort((a, b) => normalizeWord(a).localeCompare(normalizeWord(b))),
    `${scenario}: guesser sees surviving clues, sorted`,
  );
  assert.ok(
    (guessing.clues ?? []).every((clue) => clue.authorId === undefined),
    `${scenario}: no authors by default`,
  );

  guesser.socket.emit('guess:submit', { text: plan === 'correct' ? secretWord.toUpperCase() : WRONG_GUESS });

  const results = await viewsAt({ clients, round, phase: InterferencePhase.ROUND_RESULT });
  const result = results[clients.indexOf(guesser)];
  assert.equal(result.secretWord, secretWord, `${scenario}: word revealed to guesser at ROUND_RESULT`);
  const roundResult = result.result as NonNullable<InterferenceGameView['result']>;
  return {
    result,
    report: {
      scenario,
      round,
      outcome: roundResult.outcome,
      scoreDeltas: roundResult.scoreDeltas,
      scores: result.scores,
      cancelled: roundResult.clues.filter((clue) => clue.cancelled).length,
    },
  };
}

/** The server ignores Next until RESULT_HOLD_MS after the result, so wait it out (plus slack) before asking. */
const RESULT_HOLD_WAIT_MS = RESULT_HOLD_MS + 250;

/** Everyone votes to move on; half is enough and the server ignores the rest. */
async function advance({ clients }: { clients: ScriptedClient[] }) {
  await new Promise((wake) => setTimeout(wake, RESULT_HOLD_WAIT_MS));
  for (const client of clients) client.socket.emit('round:next');
}

/** TOGETHER, 4 players, 1 round: correct guess scores +1 shared. */
async function togetherCorrect({ url, log }: ScenarioInput): Promise<ScriptedRoundReport[]> {
  const scenario = 'TOGETHER correct';
  const clients = await seatPlayers({ url, count: 4, prefix: 'Together' });
  try {
    await applySettings({
      host: clients[0],
      settings: { mode: InterferenceMode.TOGETHER, rounds: 1, clueTimerSeconds: 0, guessTimerSeconds: 0 },
    });
    clients[0].socket.emit('game:start');
    const { result, report } = await playRound({ clients, round: 1, plan: 'correct', scenario });
    log(`${scenario}: ${JSON.stringify(report)}`);
    assert.equal(report.outcome, RoundOutcome.CORRECT);
    assert.deepEqual(report.scoreDeltas, [1]);
    assert.deepEqual(result.scores, [1]);
    assert.equal(result.isLastRound, true);

    // Anyone may change the verdict in TOGETHER: flip it to wrong and back, the score follows both times.
    const regrader = clients[1];
    const regraded = async ({ correct, score }: { correct: boolean; score: number }) => {
      regrader.socket.emit('result:regrade', { correct });
      const views = await Promise.all(
        clients.map((client) =>
          client.waitForView({
            description: `the verdict changed to ${correct ? 'correct' : 'wrong'}`,
            predicate: (view) =>
              view.phase === InterferencePhase.ROUND_RESULT &&
              view.result?.outcome === (correct ? RoundOutcome.CORRECT : RoundOutcome.WRONG),
          }),
        ),
      );
      for (const view of views) {
        assert.deepEqual(view.scores, [score], `${scenario}: score after regrade`);
        assert.equal(view.result?.regradedByName, regrader.name, `${scenario}: everyone sees who changed it`);
      }
    };
    await regraded({ correct: false, score: 0 });
    await regraded({ correct: true, score: 1 });

    await advance({ clients });
    const [over] = await viewsAt({ clients, round: 1, phase: InterferencePhase.GAME_OVER });
    assert.deepEqual(over.final?.scores, [1]);
    assert.equal(over.final?.rating, 'Perfect Signal');
    return [report];
  } finally {
    for (const client of clients) client.stop();
  }
}

/** TEAMS, 3 teams of 2, 1 turn each: wrong (+1 to both other teams), correct (+1 own team), wrong again. */
async function teamsScoring({ url, log }: ScenarioInput): Promise<ScriptedRoundReport[]> {
  const scenario = 'TEAMS x3';
  const clients = await seatPlayers({ url, count: 6, prefix: 'Teams' });
  try {
    await applySettings({
      host: clients[0],
      settings: {
        mode: InterferenceMode.TEAMS,
        teamCount: 3,
        turnsPerTeam: 1,
        clueTimerSeconds: 0,
        guessTimerSeconds: 0,
      },
    });
    for (const [i, client] of clients.entries()) {
      const updated = client.next('team:updated');
      client.socket.emit('team:join', { team: i % 3 });
      await updated;
    }
    clients[0].socket.emit('game:start');

    // Team order is shuffled at game start, so expected scores follow whichever team guesses.
    const plans: GuessPlan[] = ['wrong', 'correct', 'wrong'];
    const guessingTeams: number[] = [];
    let expected = [0, 0, 0];
    const reports: ScriptedRoundReport[] = [];
    for (const [index, plan] of plans.entries()) {
      const round = index + 1;
      const { result, report } = await playRound({ clients, round, plan, scenario: `${scenario} round ${round}` });
      log(`${scenario}: ${JSON.stringify(report)}`);
      const guessing = result.guesserTeam as number;
      assert.ok(!guessingTeams.includes(guessing), `${scenario}: guesser team rotates`);
      guessingTeams.push(guessing);
      const deltas = expected.map((_, team) => Number((team === guessing) === (plan === 'correct')));
      expected = expected.map((score, team) => score + deltas[team]);
      assert.deepEqual(report.scoreDeltas, deltas, `${scenario} round ${round} deltas`);
      assert.deepEqual(report.scores, expected, `${scenario} round ${round} scores`);
      reports.push(report);
      await advance({ clients });
    }
    const [over] = await viewsAt({ clients, round: 3, phase: InterferencePhase.GAME_OVER });
    assert.deepEqual(over.final?.scores, expected);
    assert.deepEqual(over.final?.winningTeams, [guessingTeams[1]]);
    return reports;
  } finally {
    for (const client of clients) client.stop();
  }
}

/** The clue timer that ends the SOLO round with a silent giver (the bound minimum, to keep the smoke short). */
const SOLO_CLUE_TIMER_SECONDS = 15;

interface SoloPlan {
  plan: GuessPlan;
  /** One destructive clue giver sends no clue: no clue, no points (the round ends on the clue timer). */
  silentDestructive?: boolean;
}

/**
 * SOLO, 5 players, Auto destructive clue givers (2 of 4 givers), 1 turn each, guess timer off. Checks, per round: exactly the dealt
 * destructive clue givers see their role and nobody else gets a role or destructive id before ROUND_RESULT; the guesser's clues carry
 * only text and cancelled; CLUING goes to REVIEW with duplicates cancelled, the guesser sees no clues there, a destructive clue giver's
 * cancel and restore show their name to the givers (never to the guesser), a giver locks in; and the exact SOLO points for correct, wrong, and a destructive clue giver who sent no clue.
 */
async function soloScoring({ url, log }: ScenarioInput): Promise<ScriptedRoundReport[]> {
  const scenario = 'SOLO x5';
  const clients = await seatPlayers({ url, count: 5, prefix: 'Solo' });
  const nameOf = (id: string) => clients.find((c) => c.playerId === id)?.name ?? id;
  try {
    await applySettings({
      host: clients[0],
      settings: {
        mode: InterferenceMode.SOLO,
        turnsPerPlayer: 1,
        destructiveCount: 0,
        clueTimerSeconds: SOLO_CLUE_TIMER_SECONDS,
        guessTimerSeconds: 0,
      },
    });
    clients[0].socket.emit('game:start');

    const plans: SoloPlan[] = [
      { plan: 'correct' },
      { plan: 'wrong' },
      { plan: 'correct' },
      { plan: 'wrong' },
      { plan: 'wrong', silentDestructive: true },
    ];
    const reports: ScriptedRoundReport[] = [];
    const totals = new Map<string, number>(clients.map((c) => [c.playerId, 0]));
    for (const [index, { plan, silentDestructive }] of plans.entries()) {
      const round = index + 1;
      const label = `${scenario} round ${round} (${plan}${silentDestructive ? ', silent destructive giver' : ''})`;
      const starts = clients.map((c) => c.received.length);
      const cluing = await viewsAt({ clients, round, phase: InterferencePhase.CLUING });
      const guesserId = cluing[0].guesserId;
      const guesser = clients.find((c) => c.playerId === guesserId) as ScriptedClient;
      const givers = clients.filter((c) => c !== guesser);
      const dealt = cluing[0].destructiveCount;
      assert.equal(dealt, destructivesFor({ givers: givers.length, setting: 0 }), `${label}: destructive count`);
      const destructiveGivers = givers.filter((g) => g.view?.isDestructive);
      assert.equal(
        destructiveGivers.length,
        dealt,
        `${label}: exactly the dealt destructive clue givers see their role`,
      );
      assert.equal(guesser.view?.isDestructive, false, `${label}: the guesser is never destructive`);

      const secretWord = givers[0].view?.secretWord as string;
      const pool = cluesFor({ secretWord, count: givers.length });
      const silent = silentDestructive ? destructiveGivers[0] : null;
      const senders = givers.filter((g) => g !== silent);
      // The first two senders share a clue, so the server cancels both before REVIEW starts.
      const texts = senders.map((_, i) => (i < 2 ? pool[0] : pool[i]));
      senders.forEach((client, i) => client.socket.emit('clue:submit', { text: texts[i] }));

      const reviewing = await guesser.waitForView({
        description: `REVIEW of round ${round}`,
        predicate: (view) => view.roundNumber === round && view.phase === InterferencePhase.REVIEW,
        timeoutMs: (SOLO_CLUE_TIMER_SECONDS + 5) * 1000,
      });
      assert.equal(reviewing.clues, null, `${label}: the guesser sees no clues in REVIEW`);
      assert.equal(reviewing.clueCount, senders.length, `${label}: the guesser sees the clue count`);
      // A destructive clue giver cancels a surviving clue, then restores it: the givers see who did it each time.
      const meddler = destructiveGivers[0];
      const target = senders[senders.length - 1];
      const watcher = givers.find((g) => g !== meddler) as ScriptedClient;
      const markedBy = ({ cancelled }: { cancelled: boolean }) =>
        watcher.waitForView({
          description: `${cancelled ? 'cancel' : 'restore'} by ${meddler.name} in round ${round}`,
          predicate: (view) =>
            view.roundNumber === round &&
            view.phase === InterferencePhase.REVIEW &&
            (view.clues ?? []).some(
              (c) => c.authorId === target.playerId && c.cancelled === cancelled && c.toggledByName === meddler.name,
            ),
        });
      meddler.socket.emit('review:toggle', { authorId: target.playerId });
      await markedBy({ cancelled: true });
      meddler.socket.emit('review:toggle', { authorId: target.playerId });
      await markedBy({ cancelled: false });
      for (const giver of givers) giver.socket.emit('review:lock');

      const guessing = await guesser.waitForView({
        description: `GUESSING of round ${round}`,
        predicate: (view) => view.roundNumber === round && view.phase === InterferencePhase.GUESSING,
      });
      const guesserClues = guessing.clues ?? [];
      for (const clue of guesserClues) {
        assert.deepEqual(Object.keys(clue).sort(), ['cancelled', 'text'], `${label}: guesser clue fields`);
      }
      assert.deepEqual(
        guesserClues.map((clue) => clue.text),
        texts.slice(2).sort((a, b) => normalizeWord(a).localeCompare(normalizeWord(b))),
        `${label}: duplicates cancelled automatically, survivors sorted`,
      );

      guesser.socket.emit('guess:submit', { text: plan === 'correct' ? secretWord.toUpperCase() : WRONG_GUESS });
      const results = await viewsAt({ clients, round, phase: InterferencePhase.ROUND_RESULT });

      for (const [i, client] of clients.entries()) {
        const before = client.received.slice(starts[i]).filter(({ payload }) => {
          const view = (payload as { phase?: string } | null)?.phase;
          return view !== InterferencePhase.ROUND_RESULT && view !== InterferencePhase.GAME_OVER;
        });
        const states = before
          .filter(({ event }) => event === 'game:state')
          .map(({ payload }) => payload as InterferenceGameView);
        assert.ok(
          states.some((v) => v.phase === InterferencePhase.REVIEW),
          `${label}: SOLO has a REVIEW`,
        );
        const isDestructive = destructiveGivers.includes(client);
        if (client === guesser) {
          const leaked = before.some(({ payload }) => JSON.stringify(payload ?? null).includes('toggledByName'));
          assert.ok(!leaked, `${label}: the guesser never learns who toggled before ROUND_RESULT`);
        }
        for (const { event, payload } of before) {
          const json = JSON.stringify(payload ?? null);
          assert.ok(!json.includes('destructiveIds'), `${label}: ${client.name} got destructiveIds in ${event}`);
          if (!isDestructive) assert.ok(!json.includes('"isDestructive":true'), `${label}: ${client.name} got a role`);
        }
      }

      const result = results[0].result as NonNullable<InterferenceGameView['result']>;
      const destructiveIds = destructiveGivers.map((c) => c.playerId).sort();
      assert.deepEqual(
        [...result.destructiveIds].sort(),
        destructiveIds,
        `${label}: reveal names the destructive clue givers`,
      );
      const expected = new Map<string, number>(clients.map((c) => [c.playerId, 0]));
      if (plan === 'correct') {
        expected.set(guesserId, SOLO_POINTS.correctGuesser);
        for (const c of senders)
          if (!destructiveGivers.includes(c)) expected.set(c.playerId, SOLO_POINTS.correctConstructive);
      }
      if (plan === 'wrong') {
        for (const c of senders)
          if (destructiveGivers.includes(c)) expected.set(c.playerId, SOLO_POINTS.wrongDestructive);
      }
      assert.deepEqual(result.playerDeltas, Object.fromEntries(expected), `${label}: exact points`);
      if (silent) assert.equal(result.playerDeltas[silent.playerId], 0, `${label}: no clue, no points`);
      for (const [id, delta] of expected) totals.set(id, (totals.get(id) ?? 0) + delta);
      for (const row of results[0].standings) assert.equal(row.score, totals.get(row.playerId), `${label}: standings`);

      const report: ScriptedRoundReport = {
        scenario,
        round,
        outcome: result.outcome,
        scoreDeltas: result.scoreDeltas,
        scores: results[0].scores,
        cancelled: result.clues.filter((clue) => clue.cancelled).length,
        playerDeltas: Object.fromEntries(Object.entries(result.playerDeltas).map(([id, d]) => [nameOf(id), d])),
      };
      log(`${scenario}: ${JSON.stringify(report)}`);
      reports.push(report);
      await advance({ clients });
    }
    const [over] = await viewsAt({ clients, round: plans.length, phase: InterferencePhase.GAME_OVER });
    const top = Math.max(...totals.values());
    const winners = [...totals].filter(([, score]) => score === top).map(([id]) => id);
    assert.deepEqual([...(over.final?.winnerIds ?? [])].sort(), winners.sort(), `${scenario}: winners`);
    return reports;
  } finally {
    for (const client of clients) client.stop();
  }
}

/** Longer than the server's disconnect grace (DISCONNECT_GRACE_MS, 8 s). */
const OFFLINE_WAIT_MS = 15_000;
/** The guess timer for the offline scenario: the bound minimum, so the offline guesser's round ends soon. */
const OFFLINE_GUESS_TIMER_SECONDS = 10;

/**
 * SOLO with seats that drop for good (socket gone, no Leave), 4 players, 1 turn each, timers off. A clue giver who
 * still owes a turn goes offline: the game shrinks and never hands them a ghost turn. Then a guesser goes offline in
 * GUESSING: the game waits for them past the disconnect grace, and the guess timer ends the round as a TIMEOUT where
 * nobody scores. The game ends once the connected players have had their turns.
 */
async function soloOffline({ url, log }: ScenarioInput): Promise<ScriptedRoundReport[]> {
  const scenario = 'SOLO offline';
  const clients = await seatPlayers({ url, count: 4, prefix: 'Offline' });
  const online = new Set(clients);
  const nameOf = (id: string) => clients.find((c) => c.playerId === id)?.name ?? id;
  const totals = new Map<string, number>(clients.map((c) => [c.playerId, 0]));
  const reports: ScriptedRoundReport[] = [];
  const startCluing = async ({ round }: { round: number }) => {
    const live = [...online];
    const cluing = await viewsAt({ clients: live, round, phase: InterferencePhase.CLUING });
    const guesser = live.find((c) => c.playerId === cluing[0].guesserId);
    assert.ok(guesser, `${scenario} round ${round}: the guesser is a connected player`);
    const givers = live.filter((c) => c !== guesser);
    const pool = cluesFor({ secretWord: givers[0].view?.secretWord as string, count: givers.length });
    givers.forEach((client, i) => client.socket.emit('clue:submit', { text: pool[i] }));
    // The absent player is still dealt in as a clue giver, so CLUING may wait out the disconnect grace.
    await guesser.waitForView({
      description: `REVIEW of round ${round}`,
      predicate: (view) => view.roundNumber === round && view.phase === InterferencePhase.REVIEW,
      timeoutMs: OFFLINE_WAIT_MS,
    });
    for (const giver of givers) giver.socket.emit('review:lock');
    await guesser.waitForView({
      description: `GUESSING of round ${round}`,
      predicate: (view) => view.roundNumber === round && view.phase === InterferencePhase.GUESSING,
    });
    return { guesser, givers };
  };
  const finish = async ({ round, label }: { round: number; label: string }) => {
    const [view] = await viewsAt({ clients: [...online], round, phase: InterferencePhase.ROUND_RESULT });
    const result = view.result as NonNullable<InterferenceGameView['result']>;
    for (const [id, delta] of Object.entries(result.playerDeltas)) totals.set(id, (totals.get(id) ?? 0) + delta);
    const report: ScriptedRoundReport = {
      scenario,
      round,
      outcome: `${result.outcome}${result.voidReason ? ` ${result.voidReason}` : ''}`,
      scoreDeltas: result.scoreDeltas,
      scores: view.scores,
      cancelled: result.clues.filter((clue) => clue.cancelled).length,
      playerDeltas: Object.fromEntries(Object.entries(result.playerDeltas).map(([id, d]) => [nameOf(id), d])),
    };
    log(`${scenario} ${label}: ${JSON.stringify(report)}`);
    reports.push(report);
    return view;
  };
  const drop = (client: ScriptedClient) => {
    client.stop();
    online.delete(client);
  };
  try {
    await applySettings({
      host: clients[0],
      settings: {
        mode: InterferenceMode.SOLO,
        turnsPerPlayer: 1,
        clueTimerSeconds: 0,
        guessTimerSeconds: OFFLINE_GUESS_TIMER_SECONDS,
      },
    });
    clients[0].socket.emit('game:start');

    const first = await startCluing({ round: 1 });
    const absent = first.givers[first.givers.length - 1];
    drop(absent);
    await first.guesser.waitForView({
      description: "the game to shrink by the absent player's turn",
      predicate: (view) => view.totalRounds === 3,
    });
    first.guesser.socket.emit('guess:submit', { text: WRONG_GUESS });
    const r1 = await finish({ round: 1, label: 'giver dropped' });
    assert.equal(r1.isLastRound, false);
    await advance({ clients: [...online] });

    const second = await startCluing({ round: 2 });
    drop(second.guesser);
    // The game waits for an offline guesser in every mode: only the guess timer can end this round.
    const expired = await [...online][0].waitForView({
      description: 'the guess timer to end the round of the offline guesser',
      predicate: (view) => view.roundNumber === 2 && view.phase === InterferencePhase.ROUND_RESULT,
      timeoutMs: (OFFLINE_GUESS_TIMER_SECONDS + 5) * 1000,
    });
    assert.equal(expired.result?.outcome, RoundOutcome.TIMEOUT, `${scenario}: offline guesser times out, no void`);
    assert.equal(expired.result?.voidReason, null);
    assert.ok(
      Object.values(expired.result?.playerDeltas ?? {}).every((d) => d === 0),
      `${scenario}: nobody scores`,
    );
    await finish({ round: 2, label: 'guesser dropped' });
    await advance({ clients: [...online] });

    const third = await startCluing({ round: 3 });
    assert.notEqual(third.guesser, absent, `${scenario}: no ghost turn for the absent player`);
    third.guesser.socket.emit('guess:submit', { text: WRONG_GUESS });
    const r3 = await finish({ round: 3, label: 'last connected turn' });
    assert.equal(r3.isLastRound, true, `${scenario}: no connected player owes a turn after round 3`);
    await advance({ clients: [...online] });

    const [over] = await viewsAt({ clients: [...online], round: 3, phase: InterferencePhase.GAME_OVER });
    assert.equal(over.standings.length, 4, `${scenario}: standings keep the offline seats`);
    for (const row of over.standings) assert.equal(row.score, totals.get(row.playerId), `${scenario}: standings`);
    assert.equal(totals.get(absent.playerId), 0);
    return reports;
  } finally {
    for (const client of clients) client.stop();
  }
}

export async function runScriptedScoring(input: ScenarioInput): Promise<ScriptedRoundReport[]> {
  return [
    ...(await togetherCorrect(input)),
    ...(await teamsScoring(input)),
    ...(await soloScoring(input)),
    ...(await soloOffline(input)),
  ];
}
