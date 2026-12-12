import { describe, it, expect, beforeEach } from 'vitest';
import { MockIO } from '@games/test-utils';
import { GamePhase, type ChallengeSetup } from '@games/adtaboo-shared';
import { AdtabooRoom } from './AdtabooRoom.js';
import { buildGameState } from './buildGameState.js';
import { prepareCluingPhase } from './handlers/setupHandlers.js';

/** Team A: host1 (TM), p2 (cluer). Team B: p3 (TM), p4 (cluer). p5 has no team. */
function createRoom(): AdtabooRoom {
  const room = new AdtabooRoom('TEST', 'host1');
  const seats = [
    ['host1', 'A'],
    ['p2', 'A'],
    ['p3', 'B'],
    ['p4', 'B'],
  ] as const;
  for (const [id, team] of seats) {
    room.addPlayer(id, id, `sock-${id}`);
    room.getPlayer(id)!.team = team;
  }
  room.addPlayer('p5', 'p5', 'sock-p5');
  room.setTabooMaster('A', 'host1');
  room.setTabooMaster('B', 'p3');
  room.startGame();
  room.game!.challenges.A.cards = [
    { word: 'cat', result: null },
    { word: 'dog', result: null },
  ];
  room.game!.challenges.A.tabooWords = ['meow'];
  room.game!.challenges.A.tabooSuggestions = ['meow'];
  room.game!.challenges.B.cards = [{ word: 'sun', result: null }];
  room.game!.challenges.B.tabooWords = ['hot'];
  room.game!.challenges.B.tabooSuggestions = ['hot'];
  return room;
}

function challengesFor({ room, viewerId }: { room: AdtabooRoom; viewerId: string }) {
  return buildGameState(room, viewerId)!.challenges as { A: ChallengeSetup; B: ChallengeSetup };
}

const words = (c: ChallengeSetup) => c.cards.map((card) => card.word);

describe('buildGameState redaction', () => {
  let room: AdtabooRoom;

  beforeEach(() => {
    room = createRoom();
    expect(room.game!.challenges.A.clueGiverId).toBe('p2');
    expect(room.game!.challenges.B.clueGiverId).toBe('p4');
  });

  it('setup: a team sees the challenge it writes, not its own', () => {
    const forA = challengesFor({ room, viewerId: 'host1' });
    expect(words(forA.B)).toEqual(['sun']);
    expect(forA.B.tabooSuggestions).toEqual(['hot']);
    expect(words(forA.A)).toEqual(['???', '???']);
    expect(forA.A.tabooWords).toEqual([]);
    expect(forA.A.tabooSuggestions).toEqual([]);
  });

  it('setup: a player with no team sees no secret', () => {
    const forNobody = challengesFor({ room, viewerId: 'p5' });
    for (const challenge of [forNobody.A, forNobody.B]) {
      expect(words(challenge).every((w) => w === '???')).toBe(true);
      expect(challenge.tabooWords).toEqual([]);
    }
  });

  describe('CLUING_A', () => {
    beforeEach(() => {
      room.prepareCluingPhase('A');
      room.resolveCard(0);
    });

    it('cluer sees the words but not the taboo words', () => {
      const forCluer = challengesFor({ room, viewerId: 'p2' });
      expect(words(forCluer.A)).toEqual(['cat', 'dog']);
      expect(forCluer.A.tabooWords).toEqual([]);
    });

    it('guesser sees only resolved words and no taboo words', () => {
      const forGuesser = challengesFor({ room, viewerId: 'host1' });
      expect(words(forGuesser.A)).toEqual(['cat', '???']);
      expect(forGuesser.A.tabooWords).toEqual([]);
    });

    it('opposing team sees everything it set, but not its own upcoming challenge', () => {
      const forB = challengesFor({ room, viewerId: 'p4' });
      expect(words(forB.A)).toEqual(['cat', 'dog']);
      expect(forB.A.tabooWords).toEqual(['meow']);
      expect(words(forB.B)).toEqual(['???']);
      expect(forB.B.tabooWords).toEqual([]);
    });

    it('cluing team still sees the challenge it set for team B', () => {
      const forA = challengesFor({ room, viewerId: 'p2' });
      expect(words(forA.B)).toEqual(['sun']);
      expect(forA.B.tabooWords).toEqual(['hot']);
    });

    it('a player with no team sees only resolved words', () => {
      const forNobody = challengesFor({ room, viewerId: 'p5' });
      expect(words(forNobody.A)).toEqual(['cat', '???']);
      expect(forNobody.A.tabooWords).toEqual([]);
      expect(forNobody.B.tabooWords).toEqual([]);
    });
  });

  it('REVIEW_A: team A challenge is public, team B challenge still hidden from team B', () => {
    room.game!.phase = GamePhase.REVIEW_A;
    const forB = challengesFor({ room, viewerId: 'p4' });
    const forA = challengesFor({ room, viewerId: 'host1' });
    expect(forA.A.tabooWords).toEqual(['meow']);
    expect(words(forA.A)).toEqual(['cat', 'dog']);
    expect(words(forB.B)).toEqual(['???']);
    expect(forB.B.tabooWords).toEqual([]);
  });

  it('CLUING_B: team B cluer sees its words, team B guesser does not', () => {
    room.game!.phase = GamePhase.CLUING_B;
    expect(words(challengesFor({ room, viewerId: 'p4' }).B)).toEqual(['sun']);
    expect(words(challengesFor({ room, viewerId: 'p3' }).B)).toEqual(['???']);
    expect(challengesFor({ room, viewerId: 'p3' }).A.tabooWords).toEqual(['meow']);
  });
});

describe('clue:start payloads', () => {
  it('sends words only to the cluer and the opposing team, taboo words only to the opposing team', () => {
    const room = createRoom();
    const io = new MockIO();
    prepareCluingPhase(room, 'A', io as never);

    const payloadFor = (id: string) => io.getRoomEvent(`sock-${id}`, 'clue:start')[0][0] as ChallengeSetup;
    expect(words(payloadFor('p2'))).toEqual(['cat', 'dog']);
    expect(payloadFor('p2').tabooWords).toEqual([]);
    expect(words(payloadFor('host1'))).toEqual(['???', '???']);
    expect(payloadFor('host1').tabooWords).toEqual([]);
    for (const id of ['p3', 'p4']) {
      expect(words(payloadFor(id))).toEqual(['cat', 'dog']);
      expect(payloadFor(id).tabooWords).toEqual(['meow']);
    }
    expect(io.getRoomEvent('sock-p5', 'clue:start')).toHaveLength(0);
  });
});
