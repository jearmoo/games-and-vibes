import type { AdtabooRoom } from './AdtabooRoom.js';
import { GamePhase, type ChallengeSetup, type TeamId, type WordCard } from '@games/adtaboo-shared';

/** A challenge becomes public once its team has played it: the review reveals every word to the room. */
function isChallengePublic({ phase, team }: { phase: GamePhase; team: TeamId }): boolean {
  if (phase === GamePhase.REVIEW_B || phase === GamePhase.ROUND_RESULT || phase === GamePhase.GAME_OVER) return true;
  return team === 'A' && (phase === GamePhase.REVIEW_A || phase === GamePhase.CLUING_B);
}

/** Hides unresolved words. Resolved ones were already broadcast with `clue:card-resolved`. */
export function maskCards(cards: WordCard[]): WordCard[] {
  return cards.map((c) => ({ word: c.result === 'correct' ? c.word : '???', result: c.result }));
}

/**
 * The opposing team wrote the challenge and watches it, so it sees everything. The team that will clue it sees no taboo
 * words and no unresolved words, except its cluer, who needs the words once the team's turn starts.
 */
function challengeForViewer({
  room,
  team,
  viewerId,
}: {
  room: AdtabooRoom;
  team: TeamId;
  viewerId: string;
}): ChallengeSetup {
  const game = room.game!;
  const challenge = game.challenges[team];
  const viewerTeam = room.getPlayer(viewerId)?.team ?? null;
  if (viewerTeam === room.getOpposingTeam(team) || isChallengePublic({ phase: game.phase, team })) {
    return { ...challenge };
  }
  const isCluingNow = game.phase === (team === 'A' ? GamePhase.CLUING_A : GamePhase.CLUING_B);
  const seesWords = isCluingNow && viewerId === challenge.clueGiverId;
  return {
    ...challenge,
    cards: seesWords ? challenge.cards : maskCards(challenge.cards),
    tabooWords: [],
    tabooSuggestions: [],
  };
}

export function buildGameState(room: AdtabooRoom, playerId: string) {
  if (!room.game) return null;

  return {
    phase: room.game.phase,
    round: room.game.round,
    scores: room.game.scores,
    challenges: {
      A: challengeForViewer({ room, team: 'A', viewerId: playerId }),
      B: challengeForViewer({ room, team: 'B', viewerId: playerId }),
    },
    timerEnd: room.game.timerEnd,
    turnResults: room.game.turnResults,
    roundHistory: room.getRoundHistory(),
  };
}
