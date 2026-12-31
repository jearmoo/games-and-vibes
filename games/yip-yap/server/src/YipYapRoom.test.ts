import { afterEach, describe, it, expect, vi } from 'vitest';
import { YipYapRoom } from './YipYapRoom.js';
import { YIP_YAP_POINTS, YipYapPhase, type TeamId } from '@games/yip-yap-shared';

function makeRoom({ playerCount }: { playerCount: number }): YipYapRoom {
  const room = new YipYapRoom('TEST', 'p1');
  for (let i = 1; i <= playerCount; i++) {
    room.addPlayer(`p${i}`, `Player${i}`, `sock${i}`);
  }
  return room;
}

/**
 * A dealt round with known teams. Default: a1 a2 a3 on team 1, b1 b2 b3 on team 2, claim size 2 (one teammate).
 * Every player starts at 10 points so penalties are easy to read.
 */
function makeRound({
  team1 = ['a1', 'a2', 'a3'],
  team2 = ['b1', 'b2', 'b3'],
  claimSize = 2,
  timerSeconds = 60,
}: { team1?: string[]; team2?: string[]; claimSize?: number; timerSeconds?: number } = {}): YipYapRoom {
  const room = new YipYapRoom('TEST', team1[0]);
  room.settings.timerSeconds = timerSeconds;
  for (const id of [...team1, ...team2]) room.addPlayer(id, id.toUpperCase(), `sock-${id}`);
  room.startRound();
  for (const id of team1) room.getPlayer(id)!.team = 1;
  for (const id of team2) room.getPlayer(id)!.team = 2;
  for (const p of room.players.values()) p.points = 10;
  room.roundClaimSize = claimSize;
  return room;
}

function clapAndLock({ room, clapper, picks }: { room: YipYapRoom; clapper: string; picks: string[] }) {
  expect(room.clapFor({ playerId: clapper })).toEqual({ ok: true });
  for (const id of picks) expect(room.toggleTeammate({ playerId: clapper, targetId: id })).toEqual({ ok: true });
  expect(room.lockClap({ playerId: clapper })).toEqual({ ok: true });
}

function pickAndLock({ room, playerId, word }: { room: YipYapRoom; playerId: string; word: string }) {
  expect(room.pickWord({ playerId, word })).toEqual({ ok: true });
  expect(room.lockGuess({ playerId })).toEqual({ ok: true });
}

function otherWord(room: YipYapRoom): string {
  return room.words.find((w) => w !== room.teamWords[1] && w !== room.teamWords[2])!;
}

const P = YIP_YAP_POINTS;

afterEach(() => {
  vi.useRealTimers();
});

describe('YipYapRoom', () => {
  describe('dealing', () => {
    it('picks 18 distinct words and two distinct team words from them', () => {
      for (let i = 0; i < 30; i++) {
        const room = makeRoom({ playerCount: 2 + (i % 6) });
        room.startRound();
        expect(new Set(room.words).size).toBe(18);
        expect(room.teamWords[1]).not.toBe(room.teamWords[2]);
        expect(room.words).toContain(room.teamWords[1]);
        expect(room.words).toContain(room.teamWords[2]);
      }
    });

    it('balances teams within 1 for 4+ players and puts someone on each team for 2 or 3', () => {
      for (const playerCount of [2, 3, 4, 5, 6, 9]) {
        for (let i = 0; i < 20; i++) {
          const room = makeRoom({ playerCount });
          room.startRound();
          const team1 = Array.from(room.players.values()).filter((p) => p.team === 1).length;
          const team2 = Array.from(room.players.values()).filter((p) => p.team === 2).length;
          expect(team1 + team2).toBe(playerCount);
          expect(Math.min(team1, team2)).toBeGreaterThanOrEqual(1);
          if (playerCount >= 4) expect(Math.abs(team1 - team2)).toBeLessThanOrEqual(1);
        }
      }
    });

    it('gives each player only their own team word', () => {
      const room = makeRoom({ playerCount: 6 });
      room.startRound();
      for (const p of room.players.values()) {
        expect(room.getPrivateRoundStateFor({ playerId: p.id })).toEqual({
          team: p.team,
          secretWord: room.teamWords[p.team!],
        });
      }
    });

    it('starts a round with no claps, no outs and an empty ready list', () => {
      const room = makeRound();
      room.readyIds = ['a1'];
      room.startRound();
      const pub = room.getPublicRoundState()!;
      expect(pub).toMatchObject({ claps: [], outIds: [], clap: null, guessing: null });
      expect(room.readyIds).toEqual([]);
    });
  });

  describe('claim size', () => {
    it('defaults by player count: 2 under 6, 3 for 6 to 9, 4 for 10 to 13, 5 from 14', () => {
      const expected: Record<number, number> = { 2: 2, 4: 2, 5: 2, 6: 3, 9: 3, 10: 4, 13: 4, 14: 5, 20: 5 };
      for (const [count, size] of Object.entries(expected)) {
        const room = makeRoom({ playerCount: Number(count) });
        expect(room.lobbyClaimSize()).toEqual({ value: size, auto: true });
        room.startRound();
        expect(room.roundClaimSize).toBe(size);
      }
    });

    it('does not change when players go offline, for Auto or an explicit value, up to and including the deal', () => {
      const auto = makeRoom({ playerCount: 7 });
      const explicit = makeRoom({ playerCount: 7 });
      explicit.updateSettings({ playerId: 'p1', claimSize: 2 });
      for (const room of [auto, explicit]) {
        const before = room.lobbyClaimSize();
        room.getPlayer('p7')!.connected = false;
        room.getPlayer('p6')!.connected = false;
        expect(room.syncClaimSize()).toBe(false);
        expect(room.lobbyClaimSize()).toEqual(before);
        room.startRound();
        expect(room.roundClaimSize).toBe(before.value);
      }
    });

    it('lets the host set a value between 2 and the smaller team, and rejects others', () => {
      const room = makeRoom({ playerCount: 8 });
      expect(room.updateSettings({ playerId: 'p1', claimSize: 4 })).toEqual({ ok: true });
      expect(room.lobbyClaimSize()).toEqual({ value: 4, auto: false });
      expect(room.updateSettings({ playerId: 'p1', claimSize: 5 }).ok).toBe(false);
      expect(room.updateSettings({ playerId: 'p1', claimSize: 1 }).ok).toBe(false);
      expect(room.updateSettings({ playerId: 'p1', claimSize: 2.5 }).ok).toBe(false);
      expect(room.updateSettings({ playerId: 'p2', claimSize: 3 })).toEqual({
        ok: false,
        message: 'Only the host can change settings.',
      });
      expect(room.updateSettings({ playerId: 'p1', claimSize: null })).toEqual({ ok: true });
      expect(room.lobbyClaimSize()).toEqual({ value: 3, auto: true });
    });

    it('goes back to Auto when the head count changes, and stays Auto when it changes back', () => {
      const room = makeRoom({ playerCount: 8 });
      room.updateSettings({ playerId: 'p1', claimSize: 2 });
      expect(room.syncClaimSize()).toBe(false);
      room.addPlayer('p9', 'Player9', 'sock9');
      expect(room.lobbyClaimSize()).toEqual({ value: 3, auto: true });
      expect(room.syncClaimSize()).toBe(true);
      expect(room.settings.claimSize).toBeNull();
      room.removePlayer('p9');
      expect(room.lobbyClaimSize()).toEqual({ value: 3, auto: true });
    });

    it('keeps the explicit value through a round, where connection blips do not reset it', () => {
      const room = makeRoom({ playerCount: 8 });
      room.updateSettings({ playerId: 'p1', claimSize: 2 });
      room.startRound();
      expect(room.roundClaimSize).toBe(2);
      room.getPlayer('p8')!.connected = false;
      expect(room.syncClaimSize()).toBe(false);
      expect(room.settings.claimSize).toBe(2);
    });

    it('never exceeds the smaller dealt team and is fixed at deal time', () => {
      const room = makeRoom({ playerCount: 3 });
      room.startRound();
      expect(room.roundClaimSize).toBe(2);
      const big = makeRoom({ playerCount: 6 });
      big.startRound();
      big.addPlayer('late', 'Late', 'sockLate');
      expect(big.getPublicRoundState()!.claimSize).toBe(3);
    });
  });

  describe('clapping', () => {
    it('lets one player clap at a time: the first request wins', () => {
      const room = makeRound();
      expect(room.clapFor({ playerId: 'a1' })).toEqual({ ok: true });
      expect(room.clapFor({ playerId: 'b1' })).toEqual({ ok: false, message: 'A1 already clapped.' });
      expect(room.getPublicRoundState()!.clap).toEqual({ clapperId: 'a1', selectedIds: [] });
    });

    it('shares the clapper selections live and caps them at claim size minus one', () => {
      const room = makeRound({ claimSize: 3 });
      room.clapFor({ playerId: 'a1' });
      room.toggleTeammate({ playerId: 'a1', targetId: 'a2' });
      room.toggleTeammate({ playerId: 'a1', targetId: 'b1' });
      expect(room.getPublicRoundState()!.clap!.selectedIds).toEqual(['a2', 'b1']);
      expect(room.toggleTeammate({ playerId: 'a1', targetId: 'b2' }).ok).toBe(false);
      room.toggleTeammate({ playerId: 'a1', targetId: 'b1' });
      expect(room.getPublicRoundState()!.clap!.selectedIds).toEqual(['a2']);
    });

    it('only lets the clapper pick, never themself or someone not dealt in, and needs the full pick to lock', () => {
      const room = makeRound({ claimSize: 3 });
      room.addPlayer('late', 'Late', 'sockLate');
      room.clapFor({ playerId: 'a1' });
      expect(room.toggleTeammate({ playerId: 'a2', targetId: 'a3' })).toEqual({
        ok: false,
        message: 'Only A1 can pick.',
      });
      expect(room.toggleTeammate({ playerId: 'a1', targetId: 'a1' }).ok).toBe(false);
      expect(room.toggleTeammate({ playerId: 'a1', targetId: 'late' }).ok).toBe(false);
      room.toggleTeammate({ playerId: 'a1', targetId: 'a2' });
      expect(room.lockClap({ playerId: 'a1' })).toEqual({ ok: false, message: 'Pick 2 teammates first.' });
    });

    it('rejects a clap from a spectator', () => {
      const room = makeRound();
      room.addPlayer('late', 'Late', 'sockLate');
      expect(room.clapFor({ playerId: 'late' }).ok).toBe(false);
    });
  });

  describe('wrong clap', () => {
    it('puts the clapper out, charges only them at once, and the round goes on', () => {
      const room = makeRound();
      clapAndLock({ room, clapper: 'a1', picks: ['b1'] });
      expect(room.phase).toBe(YipYapPhase.ROUND);
      const pub = room.getPublicRoundState()!;
      expect(pub.outIds).toEqual(['a1']);
      expect(pub.claps).toEqual([{ clapperId: 'a1', right: false }]);
      expect(pub.clap).toBeNull();
      expect(room.getPlayer('a1')!.points).toBe(10 + P.wrongClapClapper);
      for (const id of ['a2', 'a3', 'b1', 'b2', 'b3']) expect(room.getPlayer(id)!.points).toBe(10);
    });

    it('never says which pick was wrong in the public state', () => {
      const room = makeRound({ team1: ['a1', 'a2', 'a3', 'a4'], claimSize: 3 });
      clapAndLock({ room, clapper: 'a1', picks: ['a2', 'b1'] });
      const pub = JSON.stringify(room.getPublicRoundState());
      expect(pub).not.toContain('b1');
    });

    it('an out player cannot clap again or be picked', () => {
      const room = makeRound();
      clapAndLock({ room, clapper: 'a1', picks: ['b1'] });
      expect(room.clapFor({ playerId: 'a1' })).toEqual({ ok: false, message: 'You are out this round.' });
      room.clapFor({ playerId: 'a2' });
      expect(room.toggleTeammate({ playerId: 'a2', targetId: 'a1' })).toEqual({
        ok: false,
        message: 'A1 is out this round.',
      });
      expect(room.getPublicRoundState()!.clap!.selectedIds).toEqual([]);
    });

    it('the last player still in can clap with nobody to pick, and name the word', () => {
      const room = makeRound({ team1: ['a1', 'a2'], team2: ['b1', 'b2'] });
      for (const id of ['a1', 'a2', 'b2']) room.removePlayer(id);
      expect(room.clapFor({ playerId: 'b1' })).toEqual({ ok: true });
      room.reconcileRoster();
      expect(room.getPublicRoundState()!.clap).toEqual({ clapperId: 'b1', selectedIds: [] });
      expect(room.clapperGuessWord({ playerId: 'b1', word: room.teamWords[1] })).toEqual({ ok: true });
      expect(room.getFullReveal().outcome).toBe('word-named');
    });
  });

  describe('redeal', () => {
    it('lets only the host drop a round, refunds wrong claps and deals a clean one with the same number', () => {
      const room = makeRound();
      clapAndLock({ room, clapper: 'a1', picks: ['b1'] });
      clapAndLock({ room, clapper: 'a2', picks: ['a3'] });
      const { roundsPlayed, words } = room;
      expect(room.voidRoundForRedeal({ playerId: 'a2' }).ok).toBe(false);
      expect(room.voidRoundForRedeal({ playerId: room.hostId })).toEqual({ ok: true });
      room.startRound();
      expect(room.roundsPlayed).toBe(roundsPlayed);
      expect(room.words).not.toEqual(words);
      expect(room.getPublicRoundState()).toMatchObject({ claps: [], outIds: [], clap: null, guessing: null });
      for (const p of room.getActivePlayers()) expect(p.points).toBe(10);
    });

    it('is refused outside a round and with fewer than 2 connected players', () => {
      const lobby = makeRoom({ playerCount: 4 });
      expect(lobby.voidRoundForRedeal({ playerId: 'p1' }).ok).toBe(false);
      const room = makeRound({ team1: ['a1'], team2: ['b1'] });
      room.getPlayer('b1')!.connected = false;
      expect(room.voidRoundForRedeal({ playerId: 'a1' }).ok).toBe(false);
      expect(room.roundsPlayed).toBe(1);
    });
  });

  describe('a team too small to clap', () => {
    it('hands the round to the other team once wrong claps leave fewer than a full claim', () => {
      const room = makeRound();
      clapAndLock({ room, clapper: 'a1', picks: ['b1'] });
      clapAndLock({ room, clapper: 'b1', picks: ['a2'] });
      expect(room.phase).toBe(YipYapPhase.ROUND);
      clapAndLock({ room, clapper: 'a2', picks: ['b2'] });
      expect(room.phase).toBe(YipYapPhase.GAME_OVER);
      expect(room.getFullReveal()).toMatchObject({ outcome: 'team-short', shortTeam: 1 });
      expect(room.getPlayer('a1')!.points).toBe(10 + P.wrongClapClapper + P.wrongClapOpponent);
      expect(room.getPlayer('b3')!.points).toBe(10 + P.teamShortWinner + 2 * P.wrongClapOpponent);
      const restored = YipYapRoom.fromJSON(JSON.parse(JSON.stringify(room.toJSON())));
      expect(restored.getFullReveal()).toEqual(room.getFullReveal());
      room.startRound();
      expect(room.shortTeam).toBeNull();
    });

    it('a team dealt one player loses only when that player is out', () => {
      const room = makeRound({ team1: ['a1'], team2: ['b1', 'b2', 'b3'] });
      clapAndLock({ room, clapper: 'b1', picks: ['a1'] });
      expect(room.phase).toBe(YipYapPhase.ROUND);
      clapAndLock({ room, clapper: 'a1', picks: ['b2'] });
      expect(room.getFullReveal()).toMatchObject({ outcome: 'team-short', shortTeam: 1 });
    });

    it('a leave never hands over the win', () => {
      const room = makeRound({ claimSize: 3 });
      room.removePlayer('a3');
      room.reconcileRoster();
      expect(room.phase).toBe(YipYapPhase.ROUND);
    });
  });

  describe('clapper word guess', () => {
    it('naming the other team word ends the round and pays the clapper', () => {
      const room = makeRound();
      room.clapFor({ playerId: 'a1' });
      room.toggleTeammate({ playerId: 'a1', targetId: 'a2' });
      expect(room.clapperGuessWord({ playerId: 'a1', word: room.teamWords[2] })).toEqual({ ok: true });
      expect(room.phase).toBe(YipYapPhase.GAME_OVER);
      expect(room.getFullReveal()).toMatchObject({
        outcome: 'word-named',
        clapperTeam: null,
        wordGuess: { clapperId: 'a1', team: 1, word: room.teamWords[2], right: true },
      });
      expect(room.getPlayer('a1')!.points).toBe(10 + P.wordGuessRightClapper);
      for (const id of ['a2', 'a3', 'b1', 'b2', 'b3']) expect(room.getPlayer(id)!.points).toBe(10);
    });

    it('a wrong word also ends the round, charges the clapper once and survives a restart', () => {
      const room = makeRound();
      const word = otherWord(room);
      room.clapFor({ playerId: 'a1' });
      expect(room.clapperGuessWord({ playerId: 'a1', word })).toEqual({ ok: true });
      expect(room.getFullReveal().outcome).toBe('word-missed');
      expect(room.getPlayer('a1')!.points).toBe(10 + P.wordGuessWrongClapper);
      const restored = YipYapRoom.fromJSON(JSON.parse(JSON.stringify(room.toJSON())));
      expect(restored.getFullReveal()).toEqual(room.getFullReveal());
      room.startRound();
      expect(room.wordGuess).toBeNull();
    });

    it('is only for the open clapper, with a listed word that is not their own', () => {
      const room = makeRound();
      const word = room.teamWords[2];
      expect(room.clapperGuessWord({ playerId: 'a1', word }).ok).toBe(false);
      room.clapFor({ playerId: 'a1' });
      expect(room.clapperGuessWord({ playerId: 'a2', word }).ok).toBe(false);
      expect(room.clapperGuessWord({ playerId: 'a1', word: 'not a listed word' }).ok).toBe(false);
      expect(room.clapperGuessWord({ playerId: 'a1', word: room.teamWords[1] })).toEqual({
        ok: false,
        message: "That is your own word. Pick the other team's.",
      });
      expect(room.phase).toBe(YipYapPhase.ROUND);
      room.toggleTeammate({ playerId: 'a1', targetId: 'a2' });
      room.lockClap({ playerId: 'a1' });
      expect(room.clapperGuessWord({ playerId: 'a1', word }).ok).toBe(false);
    });
  });

  describe('right clap and the guess', () => {
    it('opens the guess for the other team, named by that team word', () => {
      const room = makeRound();
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      const guessing = room.getPublicRoundState()!.guessing!;
      expect(guessing).toMatchObject({ clapperId: 'a1', team: 2, teamWord: room.teamWords[2], eligibleCount: 3 });
      expect(room.clapFor({ playerId: 'a3' }).ok).toBe(false);
    });

    it('only lets eligible members of the guessing team pick and lock', () => {
      const room = makeRound();
      clapAndLock({ room, clapper: 'b3', picks: ['a1'] }); // b3 out
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      expect(room.pickWord({ playerId: 'a3', word: room.words[0] })).toEqual({
        ok: false,
        message: 'Only the other team can guess.',
      });
      expect(room.pickWord({ playerId: 'b3', word: room.words[0] })).toEqual({
        ok: false,
        message: 'You are out this round.',
      });
      expect(room.pickWord({ playerId: 'b1', word: 'not-a-word' }).ok).toBe(false);
      expect(room.lockGuess({ playerId: 'b1' })).toEqual({ ok: false, message: 'Tap a word first.' });
      expect(room.getPublicRoundState()!.guessing!.eligibleCount).toBe(2);
    });

    it('needs more than half of the eligible guessers locked on one word', () => {
      const room = makeRound({ team2: ['b1', 'b2', 'b3', 'b4'], team1: ['a1', 'a2', 'a3', 'a4'] });
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      pickAndLock({ room, playerId: 'b1', word: room.teamWords[1] });
      pickAndLock({ room, playerId: 'b2', word: room.teamWords[1] });
      expect(room.phase).toBe(YipYapPhase.ROUND);
      pickAndLock({ room, playerId: 'b3', word: room.teamWords[1] });
      expect(room.phase).toBe(YipYapPhase.GAME_OVER);
      expect(room.getFullReveal()).toMatchObject({ outcome: 'word-stolen', guessedWord: room.teamWords[1] });
    });

    it('does not resolve a tie', () => {
      const room = makeRound({ team2: ['b1', 'b2', 'b3', 'b4'], team1: ['a1', 'a2', 'a3', 'a4'] });
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      pickAndLock({ room, playerId: 'b1', word: room.teamWords[1] });
      pickAndLock({ room, playerId: 'b2', word: room.teamWords[1] });
      pickAndLock({ room, playerId: 'b3', word: otherWord(room) });
      pickAndLock({ room, playerId: 'b4', word: otherWord(room) });
      expect(room.phase).toBe(YipYapPhase.ROUND);
    });

    it('clears a lock when the player changes their pick', () => {
      const room = makeRound();
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      pickAndLock({ room, playerId: 'b1', word: otherWord(room) });
      room.pickWord({ playerId: 'b1', word: room.teamWords[1] });
      expect(room.getPublicRoundState()!.guessing!.picks.b1).toEqual({ word: room.teamWords[1], locked: false });
      pickAndLock({ room, playerId: 'b2', word: room.teamWords[1] });
      expect(room.phase).toBe(YipYapPhase.ROUND);
      room.lockGuess({ playerId: 'b1' });
      expect(room.phase).toBe(YipYapPhase.GAME_OVER);
    });

    it('a majority on a wrong word fails the guess and the clapper team keeps their word', () => {
      const room = makeRound();
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      const wrong = otherWord(room);
      pickAndLock({ room, playerId: 'b1', word: wrong });
      pickAndLock({ room, playerId: 'b2', word: wrong });
      expect(room.getFullReveal()).toMatchObject({ outcome: 'word-kept', guessedWord: wrong, clapperTeam: 1 });
      expect(room.getPlayer('a1')!.points).toBe(10 + P.clapWonClapper);
      expect(room.getPlayer('a2')!.points).toBe(10 + P.clapWonNamed);
      expect(room.getPlayer('a3')!.points).toBe(10 + P.clapWonTeammate);
      expect(room.getPlayer('b1')!.points).toBe(10);
    });

    it('pays the steal to the whole guessing team and the bonus to those locked on the right word', () => {
      const room = makeRound();
      clapAndLock({ room, clapper: 'b3', picks: ['a3'] }); // b3 out, then a right clap by a1
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      pickAndLock({ room, playerId: 'b1', word: room.teamWords[1] });
      pickAndLock({ room, playerId: 'b2', word: room.teamWords[1] });
      expect(room.getFullReveal().outcome).toBe('word-stolen');
      expect(room.getPlayer('b1')!.points).toBe(10 + P.stealTeam + P.stealLockedBonus);
      expect(room.getPlayer('b3')!.points).toBe(10 + P.wrongClapClapper + P.stealTeam);
      expect(room.getPlayer('a1')!.points).toBe(10 + P.stolenClapper + P.wrongClapOpponent);
      expect(room.getPlayer('a2')!.points).toBe(10 + P.stolenNamed + P.wrongClapOpponent);
    });

    it('fails the guess when the timer runs out', () => {
      vi.useFakeTimers();
      const room = makeRound({ timerSeconds: 30 });
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      const onExpire = vi.fn();
      room.armGuessTimer(onExpire);
      pickAndLock({ room, playerId: 'b1', word: room.teamWords[1] });
      vi.advanceTimersByTime(29_000);
      expect(onExpire).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1_000);
      expect(onExpire).toHaveBeenCalledOnce();
      expect(room.getFullReveal()).toMatchObject({ outcome: 'word-kept', guessedWord: null });
      expect(room.getPlayer('a1')!.points).toBe(10 + P.clapWonClapper);
    });

    it('arms no timer when the timer is off', () => {
      const room = makeRound({ timerSeconds: 0 });
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      room.armGuessTimer(() => {});
      expect(room.hasGuessTimer()).toBe(false);
    });
  });

  describe('roster changes mid round', () => {
    it('drops the clap of a clapper who leaves, with no penalty', () => {
      const room = makeRound();
      room.clapFor({ playerId: 'a1' });
      room.removePlayer('a1');
      room.reconcileRoster();
      expect(room.getPublicRoundState()!.clap).toBeNull();
      expect(room.getPlayer('a1')!.points).toBe(10);
    });

    it('takes a player who leaves out of the clapper pick', () => {
      const room = makeRound({ claimSize: 3 });
      room.clapFor({ playerId: 'a1' });
      room.toggleTeammate({ playerId: 'a1', targetId: 'a2' });
      room.removePlayer('a2');
      room.reconcileRoster();
      expect(room.getPublicRoundState()!.clap!.selectedIds).toEqual([]);
    });

    it('recounts the guess majority when a guesser leaves', () => {
      const room = makeRound({ team2: ['b1', 'b2', 'b3', 'b4'] });
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      pickAndLock({ room, playerId: 'b1', word: room.teamWords[1] });
      pickAndLock({ room, playerId: 'b2', word: room.teamWords[1] });
      expect(room.phase).toBe(YipYapPhase.ROUND);
      room.removePlayer('b4');
      room.reconcileRoster();
      expect(room.phase).toBe(YipYapPhase.GAME_OVER);
      expect(room.getFullReveal().outcome).toBe('word-stolen');
    });

    it('counts a disconnected guesser as eligible', () => {
      const room = makeRound();
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      room.getPlayer('b2')!.connected = false;
      room.getPlayer('b3')!.connected = false;
      pickAndLock({ room, playerId: 'b1', word: room.teamWords[1] });
      expect(room.phase).toBe(YipYapPhase.ROUND);
      expect(room.getPublicRoundState()!.guessing!.eligibleCount).toBe(3);
    });

    it('ends the round when everyone still seated is out', () => {
      const room = makeRound();
      clapAndLock({ room, clapper: 'a1', picks: ['b1'] });
      clapAndLock({ room, clapper: 'b1', picks: ['a2'] });
      expect(room.phase).toBe(YipYapPhase.ROUND);
      for (const id of ['a2', 'a3', 'b2', 'b3']) room.removePlayer(id);
      room.reconcileRoster();
      expect(room.getFullReveal().outcome).toBe('all-out');
    });
  });

  describe('next round', () => {
    function finishedRound(): YipYapRoom {
      const room = makeRound({ team1: ['a1', 'a2'], team2: ['b1', 'b2', 'b3'] });
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      pickAndLock({ room, playerId: 'b1', word: room.teamWords[1] });
      pickAndLock({ room, playerId: 'b2', word: room.teamWords[1] });
      expect(room.phase).toBe(YipYapPhase.GAME_OVER);
      return room;
    }

    it('deals once more than half of the connected players are ready', () => {
      const room = finishedRound();
      room.setReady({ playerId: 'a1', ready: true });
      room.setReady({ playerId: 'a2', ready: true });
      expect(room.readyToDeal()).toBe(false);
      room.setReady({ playerId: 'b1', ready: true });
      expect(room.readyToDeal()).toBe(true);
    });

    it('lets a player take ready back', () => {
      const room = finishedRound();
      room.setReady({ playerId: 'a1', ready: true });
      room.setReady({ playerId: 'a1', ready: false });
      expect(room.readyIds).toEqual([]);
    });

    it('recounts when a player disconnects', () => {
      const room = finishedRound();
      room.setReady({ playerId: 'a1', ready: true });
      room.setReady({ playerId: 'a2', ready: true });
      room.getPlayer('b2')!.connected = false;
      expect(room.readyToDeal()).toBe(false);
      room.getPlayer('b3')!.connected = false;
      expect(room.readyToDeal()).toBe(true);
    });

    it('does not count a ready player who is offline', () => {
      const room = finishedRound();
      for (const id of ['a1', 'a2', 'b1']) room.setReady({ playerId: id, ready: true });
      room.getPlayer('b1')!.connected = false;
      expect(room.readyToDeal()).toBe(false);
    });

    it('rejects ready outside the result screen', () => {
      const room = makeRound();
      expect(room.setReady({ playerId: 'a1', ready: true })).toEqual({
        ok: false,
        message: 'The round is not over yet.',
      });
    });

    it('lets only the host go back to the lobby', () => {
      const room = finishedRound();
      expect(room.backToLobby({ playerId: 'a2' })).toEqual({
        ok: false,
        message: 'Only the host can go back to the lobby.',
      });
      expect(room.backToLobby({ playerId: 'a1' })).toEqual({ ok: true });
      expect(room.phase).toBe(YipYapPhase.LOBBY);
      expect(room.claps).toEqual([]);
      for (const p of room.players.values()) expect(p.team).toBeUndefined();
    });

    it('carries points across rounds', () => {
      const room = finishedRound();
      const before = room.getPlayer('b1')!.points;
      room.startRound();
      expect(room.getPlayer('b1')!.points).toBe(before);
    });
  });

  describe('DTOs', () => {
    it('hides teams during a round and shows them on the result screen', () => {
      const room = makeRound();
      expect(room.toDTO().players.every((p) => p.team === undefined)).toBe(true);
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      room.expireGuess();
      for (const p of room.toDTO().players) expect(p.team).toBe(room.getPlayer(p.id)!.team);
    });

    it('flags late joiners as not in the round', () => {
      const room = makeRound();
      room.addPlayer('late', 'Late', 'sockLate');
      const late = room.toDTO().players.find((p) => p.id === 'late')!;
      expect(late.inRound).toBe(false);
      expect(room.getPrivateRoundStateFor({ playerId: 'late' })).toBeNull();
    });

    it('reveal carries both words, teams, the clap history and every score line', () => {
      const room = makeRound();
      clapAndLock({ room, clapper: 'b1', picks: ['a1'] });
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      room.expireGuess();
      const reveal = room.getFullReveal();
      expect(reveal.teamWords).toEqual(room.teamWords);
      expect(reveal.claps).toEqual([
        { clapperId: 'b1', selectedIds: ['a1'], right: false },
        { clapperId: 'a1', selectedIds: ['a2'], right: true },
      ]);
      expect(reveal.players).toHaveLength(6);
      expect(reveal.scoreLines).toContainEqual(
        expect.objectContaining({ playerId: 'b1', source: 'wrongClapClapper', points: P.wrongClapClapper }),
      );
      expect(reveal.scoreLines).toContainEqual(
        expect.objectContaining({ playerId: 'a1', source: 'clapWonClapper', points: P.clapWonClapper }),
      );
    });
  });

  describe('rejoin snapshot and restart', () => {
    it('restores who clapped, selections, outs, guesses, locks and the timer exactly', () => {
      const room = makeRound({ team2: ['b1', 'b2', 'b3', 'b4'], claimSize: 3 });
      clapAndLock({ room, clapper: 'b3', picks: ['a1', 'a2'] });
      clapAndLock({ room, clapper: 'a1', picks: ['a2', 'a3'] });
      room.pickWord({ playerId: 'b1', word: room.teamWords[1] });
      room.pickWord({ playerId: 'b2', word: otherWord(room) });
      room.lockGuess({ playerId: 'b2' });
      const before = room.buildRejoinState({ playerId: 'b1' });

      const restored = YipYapRoom.fromJSON(JSON.parse(JSON.stringify(room.toJSON())));
      expect(restored.buildRejoinState({ playerId: 'b1' })).toEqual(before);
      expect(before!.private).toEqual({ team: 2, secretWord: room.teamWords[2] });
      expect(before!.public!.outIds).toEqual(['b3']);
      expect(before!.public!.guessing!.picks).toEqual({
        b1: { word: room.teamWords[1], locked: false },
        b2: { word: otherWord(room), locked: true },
      });
    });

    it('restores an open clap with its live selection', () => {
      const room = makeRound({ claimSize: 3 });
      room.clapFor({ playerId: 'a1' });
      room.toggleTeammate({ playerId: 'a1', targetId: 'b2' });
      const restored = YipYapRoom.fromJSON(JSON.parse(JSON.stringify(room.toJSON())));
      expect(restored.getPublicRoundState()!.clap).toEqual({ clapperId: 'a1', selectedIds: ['b2'] });
      expect(restored.lockClap({ playerId: 'a1' }).ok).toBe(false);
    });

    it('restores the result screen with the ready list and points', () => {
      const room = makeRound();
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      room.expireGuess();
      room.setReady({ playerId: 'b2', ready: true });
      const restored = YipYapRoom.fromJSON(JSON.parse(JSON.stringify(room.toJSON())));
      expect(restored.buildRejoinState({ playerId: 'b2' })).toEqual(room.buildRejoinState({ playerId: 'b2' }));
      expect(restored.buildRejoinState({ playerId: 'b2' })!.readyIds).toEqual(['b2']);
      expect(restored.getPlayer('a1')!.points).toBe(10 + P.clapWonClapper);
    });

    it('expires a guess whose timer ran out while the server was down', () => {
      vi.useFakeTimers();
      const room = makeRound({ timerSeconds: 10 });
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      const json = JSON.parse(JSON.stringify(room.toJSON()));
      vi.advanceTimersByTime(20_000);
      const restored = YipYapRoom.fromJSON(json);
      const onExpire = vi.fn();
      restored.armGuessTimer(onExpire);
      vi.advanceTimersByTime(0);
      expect(onExpire).toHaveBeenCalledOnce();
      expect(restored.phase).toBe(YipYapPhase.GAME_OVER);
    });

    it('returns null in the lobby and falls back to the lobby for a bad persisted phase', () => {
      const room = makeRoom({ playerCount: 2 });
      expect(room.buildRejoinState({ playerId: 'p1' })).toBeNull();
      const json = room.toJSON() as Record<string, unknown>;
      json.phase = 'bogus-phase';
      expect(YipYapRoom.fromJSON(json).phase).toBe(YipYapPhase.LOBBY);
    });

    it('defaults new settings for a room saved before claim size existed', () => {
      const room = makeRoom({ playerCount: 2 });
      const json = room.toJSON() as { settings: Record<string, unknown> };
      json.settings = { timerSeconds: 45 };
      expect(YipYapRoom.fromJSON(json).settings).toEqual({
        timerSeconds: 45,
        claimSize: null,
        claimSizeHeadCount: null,
      });
    });
  });

  describe('resetToLobby', () => {
    it('drops removed players and clears every round field', () => {
      const room = makeRound();
      room.removePlayer('b3');
      clapAndLock({ room, clapper: 'a1', picks: ['a2'] });
      room.expireGuess();
      room.resetToLobby();
      expect(room.players.has('b3')).toBe(false);
      expect(room.toDTO()).toMatchObject({ phase: YipYapPhase.LOBBY, round: null, reveal: null, readyIds: [] });
      expect(room.teamWords).toEqual({ 1: '', 2: '' } satisfies Record<TeamId, string>);
    });
  });
});

describe('YipYapRoom persistence of kicks and the host hand back', () => {
  it('a restart keeps the hand back for the original host', () => {
    const room = new YipYapRoom('SEAT', 'h');
    room.addPlayer('h', 'Host', 'sh');
    room.addPlayer('b', 'Bob', 'sb');
    room.getPlayer('h')!.connected = false;
    room.handOffHost('b');

    const json = JSON.parse(JSON.stringify(room.toJSON()));
    expect(json).toMatchObject({ kickedIds: [], hostHandback: { originalHostId: 'h', interimHostId: 'b' } });
    const restored = YipYapRoom.fromJSON(json);
    expect(restored.reclaimHost('h')).toBe(true);
    expect(restored.hostId).toBe('h');
  });
});
