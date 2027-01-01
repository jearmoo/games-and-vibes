import { describe, expect, it } from 'vitest';
import { YIP_YAP_POINTS, scoreRound, type RoundFacts, type ScoreLine } from '@games/yip-yap-shared';

const P = YIP_YAP_POINTS;

/** a1 a2 a3 share a word, b1 b2 b3 share the other. */
const players: RoundFacts['players'] = [
  { id: 'a1', team: 1 },
  { id: 'a2', team: 1 },
  { id: 'a3', team: 1 },
  { id: 'b1', team: 2 },
  { id: 'b2', team: 2 },
  { id: 'b3', team: 2 },
];

function totals(lines: ScoreLine[]): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(players.map((p) => [p.id, 0]));
  for (const line of lines) out[line.playerId] += line.points;
  return out;
}

function sourcesFor({ lines, playerId }: { lines: ScoreLine[]; playerId: string }): string[] {
  return lines.filter((l) => l.playerId === playerId).map((l) => l.source);
}

describe('scoreRound', () => {
  it('right clap, word kept: clapper, named teammates and the other teammates each score their line', () => {
    const lines = scoreRound({
      players,
      claps: [{ clapperId: 'a1', selectedIds: ['a2'], right: true }],
      guess: { stolen: false, lockedRightIds: [] },
    });
    expect(totals(lines)).toEqual({
      a1: P.clapWonClapper,
      a2: P.clapWonNamed,
      a3: P.clapWonTeammate,
      b1: 0,
      b2: 0,
      b3: 0,
    });
    expect(sourcesFor({ lines, playerId: 'a2' })).toEqual(['clapWonNamed']);
  });

  it('right clap, word stolen: clapper and named lines, steal for the whole guessing team, bonus for locked right', () => {
    const lines = scoreRound({
      players,
      claps: [{ clapperId: 'a1', selectedIds: ['a2'], right: true }],
      guess: { stolen: true, lockedRightIds: ['b1', 'b2'] },
    });
    expect(totals(lines)).toEqual({
      a1: P.stolenClapper,
      a2: P.stolenNamed,
      a3: 0,
      b1: P.stealTeam + P.stealLockedBonus,
      b2: P.stealTeam + P.stealLockedBonus,
      b3: P.stealTeam,
    });
  });

  it('wrong clap: the clapper pays, a wrongly picked opponent gets the decoy line, every opponent the opponent line', () => {
    const lines = scoreRound({
      players,
      claps: [
        { clapperId: 'a1', selectedIds: ['b1'], right: false },
        { clapperId: 'a2', selectedIds: ['b2'], right: false },
      ],
      guess: null,
    });
    expect(totals(lines)).toEqual({
      a1: P.wrongClapClapper,
      a2: P.wrongClapClapper,
      a3: 0,
      b1: 2 * P.wrongClapOpponent + P.wrongClapDecoy,
      b2: 2 * P.wrongClapOpponent + P.wrongClapDecoy,
      b3: 2 * P.wrongClapOpponent,
    });
  });

  it('adds wrong claps and the right clap result together', () => {
    const lines = scoreRound({
      players,
      claps: [
        { clapperId: 'b3', selectedIds: ['a1'], right: false },
        { clapperId: 'a1', selectedIds: ['a2'], right: true },
      ],
      guess: { stolen: false, lockedRightIds: [] },
    });
    expect(totals(lines)).toEqual({
      a1: P.clapWonClapper + P.wrongClapOpponent + P.wrongClapDecoy,
      a2: P.clapWonNamed + P.wrongClapOpponent,
      a3: P.clapWonTeammate + P.wrongClapOpponent,
      b1: 0,
      b2: 0,
      b3: P.wrongClapClapper,
    });
  });

  it('a wrong clap that mixes a teammate and an opponent pays the decoy line only to the opponent', () => {
    const lines = scoreRound({
      players,
      claps: [{ clapperId: 'a1', selectedIds: ['a2', 'b1'], right: false }],
      guess: null,
    });
    expect(totals(lines)).toEqual({
      a1: P.wrongClapClapper,
      a2: 0,
      a3: 0,
      b1: P.wrongClapOpponent + P.wrongClapDecoy,
      b2: P.wrongClapOpponent,
      b3: P.wrongClapOpponent,
    });
  });

  it('pays a player the decoy line once a round, however many clappers they fooled', () => {
    const lines = scoreRound({
      players,
      claps: [
        { clapperId: 'a1', selectedIds: ['b1', 'b2'], right: false },
        { clapperId: 'a2', selectedIds: ['b1', 'b3'], right: false },
      ],
      guess: null,
    });
    for (const playerId of ['b1', 'b2', 'b3']) {
      expect(sourcesFor({ lines, playerId }).filter((s) => s === 'wrongClapDecoy')).toHaveLength(1);
    }
  });

  it('pays nothing for a right clap when there was no guess', () => {
    expect(
      scoreRound({ players, claps: [{ clapperId: 'a1', selectedIds: ['a2'], right: true }], guess: null }),
    ).toEqual([]);
  });

  it('a word guess pays or charges only the clapper, on top of earlier wrong claps', () => {
    const claps = [{ clapperId: 'b1', selectedIds: ['a2'], right: false }];
    const score = (right: boolean) =>
      totals(scoreRound({ players, claps, guess: null, wordGuess: { clapperId: 'a1', team: 1, word: 'x', right } }));
    const others = { a2: P.wrongClapDecoy + P.wrongClapOpponent, a3: P.wrongClapOpponent, b2: 0, b3: 0 };
    expect(score(true)).toEqual({
      ...others,
      a1: P.wordGuessRightClapper + P.wrongClapOpponent,
      b1: P.wrongClapClapper,
    });
    expect(score(false)).toEqual({
      ...others,
      a1: P.wordGuessWrongClapper + P.wrongClapOpponent,
      b1: P.wrongClapClapper,
    });
  });

  it('a short team pays every member of the other team', () => {
    const claps = [{ clapperId: 'a1', selectedIds: ['b1'], right: false }];
    expect(totals(scoreRound({ players, claps, guess: null, shortTeam: 1 }))).toEqual({
      a1: P.wrongClapClapper,
      a2: 0,
      a3: 0,
      b1: P.teamShortWinner + P.wrongClapDecoy + P.wrongClapOpponent,
      b2: P.teamShortWinner + P.wrongClapOpponent,
      b3: P.teamShortWinner + P.wrongClapOpponent,
    });
  });

  it('leaves out zero point lines and gives every line a reason', () => {
    const lines = scoreRound({
      players,
      claps: [
        { clapperId: 'b1', selectedIds: ['a1'], right: false },
        { clapperId: 'a1', selectedIds: ['a2'], right: true },
      ],
      guess: { stolen: true, lockedRightIds: ['b2'] },
    });
    for (const line of lines) {
      expect(line.points).not.toBe(0);
      expect(line.points).toBe(P[line.source]);
      expect(line.reason.length).toBeGreaterThan(0);
    }
  });

  it('keeps the point table names the balance sheet uses', () => {
    expect(Object.keys(P).sort()).toEqual(
      [
        'clapWonClapper',
        'clapWonNamed',
        'clapWonTeammate',
        'stolenClapper',
        'stolenNamed',
        'stealTeam',
        'stealLockedBonus',
        'wrongClapClapper',
        'wrongClapDecoy',
        'wrongClapOpponent',
        'wordGuessRightClapper',
        'wordGuessWrongClapper',
        'teamShortWinner',
      ].sort(),
    );
  });
});
