import { describe, it, expect, beforeEach } from 'vitest';
import { AdtabooRoom } from './AdtabooRoom';
import { GamePhase } from '@games/adtaboo-shared';

function createTestRoom(): AdtabooRoom {
  const room = new AdtabooRoom('TEST', 'host1');
  room.addPlayer('host1', 'Host', 'sock1');
  room.addPlayer('p2', 'Player2', 'sock2');
  room.addPlayer('p3', 'Player3', 'sock3');
  room.addPlayer('p4', 'Player4', 'sock4');

  room.getPlayer('host1')!.team = 'A';
  room.getPlayer('p2')!.team = 'A';
  room.getPlayer('p3')!.team = 'B';
  room.getPlayer('p4')!.team = 'B';

  room.setTabooMaster('A', 'host1');
  room.setTabooMaster('B', 'p3');

  return room;
}

describe('AdtabooRoom', () => {
  let room: AdtabooRoom;

  beforeEach(() => {
    room = createTestRoom();
  });

  describe('player management', () => {
    it('adds and retrieves players', () => {
      expect(room.players.size).toBe(4);
      expect(room.getPlayer('host1')?.name).toBe('Host');
    });

    it('removes players and clears TM', () => {
      room.removePlayer('host1');
      expect(room.players.size).toBe(3);
      expect(room.tabooMasters.A).toBeNull();
    });

    it('finds player by name', () => {
      expect(room.getPlayerByName('Player2')?.id).toBe('p2');
    });

    it('gets team players (connected only)', () => {
      const teamA = room.getTeamPlayers('A');
      expect(teamA).toHaveLength(2);
      room.getPlayer('p2')!.connected = false;
      expect(room.getTeamPlayers('A')).toHaveLength(1);
    });
  });

  describe('taboo master', () => {
    it('sets taboo master', () => {
      expect(room.setTabooMaster('A', 'p2')).toBe(true);
      expect(room.tabooMasters.A).toBe('p2');
    });

    it('rejects wrong team', () => {
      expect(room.setTabooMaster('A', 'p3')).toBe(false);
    });

    it('ensureTabooMaster picks a connected teammate when the TM is offline', () => {
      room.getPlayer('host1')!.connected = false;
      const newTM = room.ensureTabooMaster('A');
      expect(newTM).toBe('p2');
      expect(room.tabooMasters.A).toBe('p2');
    });
  });

  describe('canStart', () => {
    it('succeeds with valid setup', () => {
      expect(room.canStart()).toEqual({ ok: true });
    });

    it('fails without enough players', () => {
      room.getPlayer('p2')!.connected = false;
      const result = room.canStart();
      expect(result.ok).toBe(false);
    });
  });

  describe('game flow', () => {
    beforeEach(() => {
      room.startGame();
    });

    it('starts in PARALLEL_SETUP', () => {
      expect(room.game?.phase).toBe(GamePhase.PARALLEL_SETUP);
      expect(room.game?.round).toBe(1);
    });

    it('sets clue giver', () => {
      expect(room.setClueGiver('A', 'p2')).toBe(true);
      expect(room.game?.challenges.A.clueGiverId).toBe('p2');
    });

    it('rejects clue giver from wrong team', () => {
      expect(room.setClueGiver('A', 'p3')).toBe(false);
    });

    it('suggests and removes taboo words', () => {
      room.suggestTabooWord('A', 'forbidden');
      expect(room.game?.challenges.A.tabooSuggestions).toContain('forbidden');

      room.removeTabooWord('A', 'forbidden');
      expect(room.game?.challenges.A.tabooSuggestions).not.toContain('forbidden');
    });

    it('normalizes taboo words', () => {
      room.suggestTabooWord('A', '  HELLO  ');
      expect(room.game?.challenges.A.tabooSuggestions).toContain('hello');
    });

    it('rejects duplicate taboo words', () => {
      room.suggestTabooWord('A', 'word');
      room.suggestTabooWord('A', 'word');
      expect(room.game?.challenges.A.tabooSuggestions).toHaveLength(1);
    });

    it('confirms only when exactly maxTabooWords suggestions', () => {
      room.settings.maxTabooWords = 3;
      room.suggestTabooWord('A', 'word1');
      expect(room.confirmChallenge('A')).toBe(false); // only 1 of 3

      room.suggestTabooWord('A', 'word2');
      room.suggestTabooWord('A', 'word3');
      expect(room.confirmChallenge('A')).toBe(true);
      expect(room.game?.challenges.A.ready).toBe(true);

      expect(room.unconfirmChallenge('A')).toBe(true);
      expect(room.game?.challenges.A.ready).toBe(false);
    });

    it('allows more suggestions than maxTabooWords', () => {
      room.settings.maxTabooWords = 2;
      room.suggestTabooWord('A', 'w1');
      room.suggestTabooWord('A', 'w2');
      room.suggestTabooWord('A', 'w3');
      expect(room.game?.challenges.A.tabooSuggestions).toHaveLength(3);
    });
  });

  describe('cluing phase', () => {
    beforeEach(() => {
      room.startGame();
      room.game!.challenges.A.cards = [
        { word: 'cat', result: null },
        { word: 'dog', result: null },
      ];
      room.game!.challenges.A.tabooWords = ['meow'];
      room.game!.challenges.A.tabooBuzzes = {};
      room.setClueGiver('A', 'p2');
      room.prepareCluingPhase('A');
    });

    it('sets CLUING_A phase', () => {
      expect(room.game?.phase).toBe(GamePhase.CLUING_A);
      expect(room.getCluingTeam()).toBe('A');
    });

    it('resolves cards and updates score', () => {
      expect(room.resolveCard(0)).toBe(true);
      expect(room.game?.challenges.A.cards[0].result).toBe('correct');
      expect(room.game?.scores.A).toBe(3);
    });

    it('rejects invalid card index', () => {
      expect(room.resolveCard(-1)).toBe(false);
      expect(room.resolveCard(99)).toBe(false);
    });

    it('undoes card resolution', () => {
      room.resolveCard(0);
      expect(room.undoCard(0)).toBe(true);
      expect(room.game?.challenges.A.cards[0].result).toBeNull();
      expect(room.game?.scores.A).toBe(0);
    });

    it('buzzes taboo words', () => {
      const count = room.buzzTabooWord('meow');
      expect(count).toBe(1);
      expect(room.game?.scores.A).toBe(-1);
    });

    it('undoes taboo buzzes', () => {
      room.buzzTabooWord('meow');
      room.undoBuzzTabooWord('meow');
      expect(room.game?.scores.A).toBe(0);
    });

    it('rejects buzz on non-taboo word', () => {
      expect(room.buzzTabooWord('notataboo')).toBe(0);
    });

    it('detects all cards resolved', () => {
      expect(room.allCardsResolved()).toBe(false);
      room.resolveCard(0);
      room.resolveCard(1);
      expect(room.allCardsResolved()).toBe(true);
    });

    it('ends cluing and transitions to review', () => {
      room.resolveCard(0);
      const result = room.endCluing();
      expect(result).not.toBeNull();
      expect(result!.nextPhase).toBe(GamePhase.REVIEW_A);
      expect(result!.turnScore.correct).toBe(1);
      expect(result!.turnScore.missed).toBe(1);
    });
  });

  describe('round lifecycle', () => {
    it('archives rounds and transitions to ROUND_RESULT', () => {
      room.startGame();
      room.game!.challenges.A.cards = [{ word: 'cat', result: null }];
      room.game!.challenges.A.tabooWords = ['meow'];
      room.game!.challenges.A.tabooBuzzes = {};
      room.game!.challenges.B.cards = [{ word: 'dog', result: null }];
      room.game!.challenges.B.tabooWords = ['bark'];
      room.game!.challenges.B.tabooBuzzes = {};
      room.setClueGiver('A', 'p2');
      room.setClueGiver('B', 'p4');

      room.prepareCluingPhase('A');
      room.resolveCard(0);
      room.endCluing(); // -> REVIEW_A
      room.lockInReview(); // -> CLUING_B

      room.resolveCard(0);
      room.endCluing(); // -> REVIEW_B
      const result = room.lockInReview(); // -> ROUND_RESULT

      expect(result).not.toBeNull();
      expect(result!.nextPhase).toBe(GamePhase.ROUND_RESULT);
      expect(room.roundHistory).toHaveLength(1);
      expect(room.roundHistory[0].round).toBe(1);
    });

    it('ends game when round reaches fixed rounds limit', () => {
      room.settings.rounds = 1;
      room.startGame();
      room.game!.challenges.A.cards = [{ word: 'cat', result: null }];
      room.game!.challenges.A.tabooWords = [];
      room.game!.challenges.A.tabooBuzzes = {};
      room.game!.challenges.B.cards = [{ word: 'dog', result: null }];
      room.game!.challenges.B.tabooWords = [];
      room.game!.challenges.B.tabooBuzzes = {};
      room.setClueGiver('A', 'p2');
      room.setClueGiver('B', 'p4');

      room.prepareCluingPhase('A');
      room.endCluing(); // -> REVIEW_A
      room.lockInReview(); // -> CLUING_B
      room.endCluing(); // -> REVIEW_B
      const result = room.lockInReview(); // -> GAME_OVER (round 1 of 1)

      expect(result).not.toBeNull();
      expect(result!.nextPhase).toBe(GamePhase.GAME_OVER);
    });

    it('never auto-ends game with unlimited rounds', () => {
      room.settings.rounds = null;
      room.startGame();
      room.game!.challenges.A.cards = [{ word: 'cat', result: null }];
      room.game!.challenges.A.tabooWords = [];
      room.game!.challenges.A.tabooBuzzes = {};
      room.game!.challenges.B.cards = [{ word: 'dog', result: null }];
      room.game!.challenges.B.tabooWords = [];
      room.game!.challenges.B.tabooBuzzes = {};
      room.setClueGiver('A', 'p2');
      room.setClueGiver('B', 'p4');

      room.prepareCluingPhase('A');
      room.endCluing(); // -> REVIEW_A
      room.lockInReview(); // -> CLUING_B
      room.endCluing(); // -> REVIEW_B
      const result = room.lockInReview(); // -> ROUND_RESULT (unlimited)

      expect(result).not.toBeNull();
      expect(result!.nextPhase).toBe(GamePhase.ROUND_RESULT);
    });

    it('advances to next round', () => {
      room.startGame();
      room.game!.challenges.A.cards = [{ word: 'cat', result: null }];
      room.game!.challenges.A.tabooWords = [];
      room.game!.challenges.A.tabooBuzzes = {};
      room.game!.challenges.B.cards = [{ word: 'dog', result: null }];
      room.game!.challenges.B.tabooWords = [];
      room.game!.challenges.B.tabooBuzzes = {};
      room.setClueGiver('A', 'p2');
      room.setClueGiver('B', 'p4');

      room.prepareCluingPhase('A');
      room.endCluing(); // -> REVIEW_A
      room.lockInReview(); // -> CLUING_B
      room.endCluing(); // -> REVIEW_B
      room.lockInReview(); // -> ROUND_RESULT

      room.advanceToNextRound();
      expect(room.game?.round).toBe(2);
      expect(room.game?.phase).toBe(GamePhase.PARALLEL_SETUP);
    });
  });

  describe('serialization', () => {
    it('round-trips through toJSON/fromJSON', () => {
      room.startGame();
      const json = room.toJSON();
      const restored = AdtabooRoom.fromJSON(json);

      expect(restored.code).toBe('TEST');
      expect(restored.hostId).toBe('host1');
      expect(restored.players.size).toBe(4);
      expect(restored.game?.phase).toBe(GamePhase.PARALLEL_SETUP);
      expect(restored.tabooMasters).toEqual({ A: 'host1', B: 'p3' });
    });

    it('round-trips with unlimited rounds setting', () => {
      room.settings.rounds = null;
      room.startGame();
      const json = room.toJSON();
      const restored = AdtabooRoom.fromJSON(json);

      expect(restored.settings.rounds).toBeNull();
      expect(restored.game?.phase).toBe(GamePhase.PARALLEL_SETUP);
    });

    it('restores players as disconnected', () => {
      const json = room.toJSON();
      const restored = AdtabooRoom.fromJSON(json);

      for (const [, player] of restored.players) {
        expect(player.connected).toBe(false);
        expect(player.socketId).toBe('');
      }
    });
  });

  describe('resetToLobby', () => {
    it('clears game state', () => {
      room.startGame();
      room.resetToLobby();
      expect(room.game).toBeNull();
      expect(room.roundHistory).toHaveLength(0);
    });

    it('purges soft-removed players', () => {
      room.startGame();
      room.removePlayer('p4');
      expect(room.getPlayer('p4')?.removed).toBe(true);
      room.game!.phase = GamePhase.GAME_OVER;
      room.resetToLobby();
      expect(room.getPlayer('p4')).toBeUndefined();
      expect(room.players.size).toBe(3);
    });
  });

  describe('soft-remove during active game', () => {
    it('soft-removes player during active game', () => {
      room.startGame();
      room.removePlayer('p4');
      expect(room.players.size).toBe(4);
      expect(room.getPlayer('p4')?.removed).toBe(true);
      expect(room.getPlayer('p4')?.connected).toBe(false);
    });

    it('hard-deletes player when no game is active', () => {
      room.removePlayer('p4');
      expect(room.players.size).toBe(3);
      expect(room.getPlayer('p4')).toBeUndefined();
    });

    it('hard-deletes player in LOBBY phase', () => {
      room.startGame();
      room.game!.phase = GamePhase.LOBBY;
      room.removePlayer('p4');
      expect(room.getPlayer('p4')).toBeUndefined();
    });

    it('hard-deletes player in GAME_OVER phase', () => {
      room.startGame();
      room.game!.phase = GamePhase.GAME_OVER;
      room.removePlayer('p4');
      expect(room.getPlayer('p4')).toBeUndefined();
    });

    it('getPlayerByName finds soft-removed players', () => {
      room.startGame();
      room.removePlayer('p4');
      expect(room.getPlayerByName('Player4')?.removed).toBe(true);
    });

    it('getTeamPlayers excludes soft-removed players', () => {
      room.startGame();
      expect(room.getTeamPlayers('B')).toHaveLength(2);
      room.removePlayer('p4');
      expect(room.getTeamPlayers('B')).toHaveLength(1);
    });

    it('getActivePlayers excludes soft-removed players', () => {
      room.startGame();
      expect(room.getActivePlayers()).toHaveLength(4);
      room.removePlayer('p4');
      expect(room.getActivePlayers()).toHaveLength(3);
    });

    it('playerDTOs leaves out soft-removed players so rosters and pickers hide them', () => {
      room.startGame();
      room.removePlayer('p4');
      expect(room.playerDTOs().map((p) => p.id)).toEqual(['host1', 'p2', 'p3']);
      expect(room.toDTO().players.map((p) => p.id)).not.toContain('p4');
    });

    it('hands taboo master to a connected teammate on soft-remove', () => {
      room.startGame();
      room.removePlayer('p3');
      expect(room.tabooMasters.B).toBe('p4');
    });

    it('clears taboo master on soft-remove when no teammate is connected', () => {
      room.startGame();
      room.getPlayer('p4')!.connected = false;
      room.removePlayer('p3');
      expect(room.tabooMasters.B).toBeNull();
    });

    it('serializes and restores removed flag', () => {
      room.startGame();
      room.removePlayer('p4');
      const json = room.toJSON();
      const restored = AdtabooRoom.fromJSON(json);
      expect(restored.getPlayer('p4')?.removed).toBe(true);
      expect(restored.getPlayerByName('Player4')?.removed).toBe(true);
    });
  });

  describe('pickDefaultClueGiver', () => {
    it('picks first connected non-TM player', () => {
      room.startGame();
      // TM for A is host1, so default clue-giver should be p2 (the other team A player)
      expect(room.game!.challenges.A.clueGiverId).toBe('p2');
    });

    it('picks TM if they are the only player', () => {
      // Remove p2 so Team A only has host1 (who is TM)
      room.removePlayer('p2');
      room.startGame();
      expect(room.game!.challenges.A.clueGiverId).toBe('host1');
    });

    it('auto-picks on advanceToNextRound', () => {
      room.startGame();
      room.game!.challenges.A.cards = [{ word: 'cat', result: null }];
      room.game!.challenges.A.tabooWords = [];
      room.game!.challenges.A.tabooBuzzes = {};
      room.game!.challenges.B.cards = [{ word: 'dog', result: null }];
      room.game!.challenges.B.tabooWords = [];
      room.game!.challenges.B.tabooBuzzes = {};
      room.setClueGiver('A', 'p2');
      room.setClueGiver('B', 'p4');

      room.prepareCluingPhase('A');
      room.endCluing();
      room.lockInReview();
      room.endCluing();
      room.lockInReview();

      room.advanceToNextRound();
      expect(room.game!.challenges.A.clueGiverId).not.toBeNull();
      expect(room.game!.challenges.B.clueGiverId).not.toBeNull();
    });
  });

  describe('recalcTurnScore', () => {
    it('recalculates after toggling a card result', () => {
      room.startGame();
      room.game!.challenges.A.cards = [
        { word: 'cat', result: 'correct' },
        { word: 'dog', result: null },
      ];
      room.game!.challenges.A.tabooWords = ['meow'];
      room.game!.challenges.A.tabooBuzzes = {};
      room.setClueGiver('A', 'p2');
      room.prepareCluingPhase('A');
      room.endCluing(); // -> REVIEW_A

      room.recalcTurnScore('A');
      expect(room.game!.turnResults.A).not.toBeNull();
      expect(room.game!.turnResults.A!.correct).toBe(1);
      expect(room.game!.turnResults.A!.points).toBe(3);

      // Toggle card off
      room.game!.challenges.A.cards[0].result = null;
      room.recalcTurnScore('A');
      expect(room.game!.turnResults.A!.correct).toBe(0);
      expect(room.game!.turnResults.A!.points).toBe(0);
    });
  });

  describe('archiveTeamData (via lockInReview)', () => {
    it('creates partial entry after REVIEW_A lock-in', () => {
      room.startGame();
      room.game!.challenges.A.cards = [{ word: 'cat', result: null }];
      room.game!.challenges.A.tabooWords = ['meow'];
      room.game!.challenges.A.tabooBuzzes = {};
      room.game!.challenges.B.cards = [{ word: 'dog', result: null }];
      room.game!.challenges.B.tabooWords = [];
      room.game!.challenges.B.tabooBuzzes = {};
      room.setClueGiver('A', 'p2');
      room.setClueGiver('B', 'p4');

      room.prepareCluingPhase('A');
      room.resolveCard(0);
      room.endCluing(); // -> REVIEW_A
      room.lockInReview(); // -> CLUING_B

      expect(room.roundHistory).toHaveLength(1);
      expect(room.roundHistory[0].teams.A).not.toBeNull();
      expect(room.roundHistory[0].teams.A!.clueGiverName).toBe('Player2');
      expect(room.roundHistory[0].teams.A!.cards).toHaveLength(1);
      expect(room.roundHistory[0].teams.B).toBeNull();
    });

    it('completes entry after REVIEW_B lock-in', () => {
      room.startGame();
      room.game!.challenges.A.cards = [{ word: 'cat', result: null }];
      room.game!.challenges.A.tabooWords = [];
      room.game!.challenges.A.tabooBuzzes = {};
      room.game!.challenges.B.cards = [{ word: 'dog', result: null }];
      room.game!.challenges.B.tabooWords = ['bark'];
      room.game!.challenges.B.tabooBuzzes = {};
      room.setClueGiver('A', 'p2');
      room.setClueGiver('B', 'p4');

      room.prepareCluingPhase('A');
      room.endCluing();
      room.lockInReview();
      room.endCluing();
      room.lockInReview();

      expect(room.roundHistory).toHaveLength(1);
      expect(room.roundHistory[0].teams.A).not.toBeNull();
      expect(room.roundHistory[0].teams.B).not.toBeNull();
      expect(room.roundHistory[0].teams.B!.tabooWords).toContain('bark');
    });
  });
});

describe('AdtabooRoom persistence of kicks and the host hand back', () => {
  it('a restart keeps the hand back for the original host', () => {
    const room = new AdtabooRoom('SEAT', 'h');
    room.addPlayer('h', 'Host', 'sh');
    room.addPlayer('b', 'Bob', 'sb');
    room.getPlayer('h')!.connected = false;
    room.handOffHost('b');

    const json = JSON.parse(JSON.stringify(room.toJSON()));
    expect(json).toMatchObject({ kickedIds: [], hostHandback: { originalHostId: 'h', interimHostId: 'b' } });
    const restored = AdtabooRoom.fromJSON(json);
    expect(restored.reclaimHost('h')).toBe(true);
    expect(restored.hostId).toBe('h');
  });
});
