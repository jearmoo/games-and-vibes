import type { BasePlayer, BasePlayerDTO, RoomDTO, RoomSettings } from '@games/server-core';

/** Internal team id. Never shown to players: once revealed, a team is named by its secret word. */
export type TeamId = 1 | 2;

export const YipYapPhase = {
  LOBBY: 'lobby',
  ROUND: 'round',
  /** The round result screen. */
  GAME_OVER: 'gameOver',
} as const;

export type YipYapPhase = (typeof YipYapPhase)[keyof typeof YipYapPhase];

/**
 * Every point source in one table, tuned from the balance sheet. Names must match the sheet.
 * Wrong clap penalties land on the clapper at once (a wrong clap is public); everything else is paid at round end.
 */
export const YIP_YAP_POINTS = {
  /** Right clap, other team failed to name the word. */
  clapWonClapper: 2,
  clapWonNamed: 1, // each teammate the clapper picked
  clapWonTeammate: 0, // each other member of the clapper's team
  /** Right clap, but the other team named the word. */
  stolenClapper: -1,
  stolenNamed: -1,
  stealTeam: 1, // each member of the guessing team
  stealLockedBonus: 0, // extra for each member who had locked in the right word
  /** Wrong clap. */
  wrongClapClapper: -2,
  wrongClapDecoy: 1, // each opposing player a clapper picked by mistake, once a round however many they fooled, paid at round end so it never leaks teams mid round
  wrongClapOpponent: 0, // each opposing player, per wrong clap, paid at round end so it never leaks teams mid round
  /** The clapper named the other team's word instead of picking teammates. Right or wrong, the round ends. */
  wordGuessRightClapper: 2,
  wordGuessWrongClapper: -2,
  /** Wrong claps left one team too small to clap, so the other team wins the round. */
  teamShortWinner: 1, // each member of the winning team
} as const;

export type PointSource = keyof typeof YIP_YAP_POINTS;

/** Teammates needed for a clap, counting the clapper. Never below this. */
export const MIN_CLAIM_SIZE = 2;

/** Default claim size by player count. MY CALL: 2 below 6 players. */
export function defaultClaimSize(playerCount: number): number {
  if (playerCount >= 14) return 5;
  if (playerCount >= 10) return 4;
  if (playerCount >= 6) return 3;
  return MIN_CLAIM_SIZE;
}

/** Largest claim size for a head count: the smaller dealt team (teams are ceil(n/2) and the rest), never below 2. */
export function maxClaimSize(playerCount: number): number {
  return Math.max(MIN_CLAIM_SIZE, Math.floor(playerCount / 2));
}

/**
 * The claim size in force for a head count. An explicit host choice holds only for the head count it was made at;
 * otherwise it is Auto (the default for the count).
 */
export function effectiveClaimSize({
  settings,
  playerCount,
}: {
  settings: Pick<YipYapSettings, 'claimSize' | 'claimSizeHeadCount'>;
  playerCount: number;
}): { value: number; auto: boolean } {
  const explicit = settings.claimSize !== null && settings.claimSizeHeadCount === playerCount;
  const raw = explicit && settings.claimSize !== null ? settings.claimSize : defaultClaimSize(playerCount);
  const value = Math.min(maxClaimSize(playerCount), Math.max(MIN_CLAIM_SIZE, raw));
  return { value, auto: !explicit };
}

/**
 * Whether wrong claps have left a team unable to make a clap. A team dealt fewer than a full claim (2 or 3 players)
 * only loses once all of it is out. Players who leave do not count as out, so a leave or kick never hands over a win.
 */
export function isTeamShort({ dealt, out, claimSize }: { dealt: number; out: number; claimSize: number }): boolean {
  return dealt - out < Math.min(claimSize, dealt);
}

/** Guess lock ins needed on one word: more than half of the eligible guessers. */
export function guessMajority(eligibleCount: number): number {
  return Math.floor(eligibleCount / 2) + 1;
}

/** Ready players needed to deal the next round: more than half of the connected players. */
export function readyMajority(connectedCount: number): number {
  return Math.floor(connectedCount / 2) + 1;
}

export interface YipYapPlayer extends BasePlayer {
  team?: TeamId;
  points: number;
}

export interface YipYapPlayerDTO extends BasePlayerDTO {
  team?: TeamId;
  points: number;
  /** True during ROUND/GAME_OVER if this player was dealt into the current round. */
  inRound?: boolean;
}

export interface YipYapSettings extends RoomSettings {
  /** Guess timer (seconds) that starts after a right clap. When it runs out the guess fails. 0 = no timer. */
  timerSeconds: number;
  /** Explicit claim size chosen by the host, or null for Auto. */
  claimSize: number | null;
  /** Players in the room, online or not, when the host chose claimSize. A different count means Auto again. */
  claimSizeHeadCount: number | null;
}

/** One finished clap. */
export interface ClapRecord {
  clapperId: string;
  /** The teammates the clapper locked in. */
  selectedIds: string[];
  right: boolean;
}

/** A clapper's try at the other team's word, made instead of picking teammates. It ends the round. */
export interface ClapperWordGuess {
  clapperId: string;
  /** Kept here because the clapper can leave the result screen, which drops them from the player list. */
  team: TeamId;
  word: string;
  right: boolean;
}

/** A clap whose clapper is still picking teammates. Selections are public and live. */
export interface OpenClap {
  clapperId: string;
  selectedIds: string[];
}

export interface GuessPick {
  word: string;
  locked: boolean;
}

/** After a right clap: the other team names the clapper team's word. */
export interface GuessingState {
  clapperId: string;
  namedIds: string[];
  /** The guessing team (internal id; clients compare it with their own private team). */
  team: TeamId;
  /** The guessing team's own secret word, which names that team on every screen. */
  teamWord: string;
  startedAt: number;
  timerSeconds: number;
  /** Guessing team members still allowed to guess: dealt in, not out, not removed. */
  eligibleCount: number;
  /** Current pick per guessing player id. */
  picks: Record<string, GuessPick>;
}

export interface PublicRoundState {
  phase: YipYapPhase;
  words: string[];
  /** Teammates a clap needs, counting the clapper. Fixed at deal time. */
  claimSize: number;
  /** Finished claps this round, oldest first. Only right or wrong is shown, never which pick was wrong. */
  claps: { clapperId: string; right: boolean }[];
  /** Players out for the rest of the round (wrong clappers). */
  outIds: string[];
  clap: OpenClap | null;
  guessing: GuessingState | null;
}

export interface PrivateRoundState {
  team: TeamId;
  secretWord: string;
}

/** How a round ended. */
export type RoundOutcome =
  | 'word-kept' // right clap, the other team failed to name the word (wrong word or time ran out)
  | 'word-stolen' // right clap, the other team named the word
  | 'word-named' // a clapper named the other team's word
  | 'word-missed' // a clapper tried to name the other team's word and was wrong
  | 'team-short' // wrong claps left one team too small to clap: the other team wins
  | 'all-out'; // every dealt in player clapped wrong

export interface ScoreLine {
  playerId: string;
  source: PointSource;
  points: number;
  reason: string;
}

export interface FullReveal {
  outcome: RoundOutcome;
  /** The team that clapped right (unset when nobody picked their teammates right). */
  clapperTeam: TeamId | null;
  /** The word the guessing team locked in, or null if time ran out or nobody guessed. */
  guessedWord: string | null;
  teamWords: Record<TeamId, string>;
  claps: ClapRecord[];
  /** Set when a clapper ended the round by naming a word. */
  wordGuess: ClapperWordGuess | null;
  /** The team that lost because wrong claps left it too small to clap. */
  shortTeam: TeamId | null;
  players: { id: string; name: string; team: TeamId; points: number }[];
  /** Every point change this round, wrong clap penalties included. */
  scoreLines: ScoreLine[];
}

export interface YipYapRoomDTO extends RoomDTO {
  players: YipYapPlayerDTO[];
  settings: YipYapSettings;
  phase: YipYapPhase | null;
  round: PublicRoundState | null;
  reveal: FullReveal | null;
  /** Players ready for the next round, on the round result screen. */
  readyIds: string[];
  roundsPlayed: number;
}

/** Facts of a finished round, the input of scoreRound. */
export interface RoundFacts {
  /** Every dealt in player with their team. */
  players: { id: string; team: TeamId }[];
  claps: ClapRecord[];
  /** Set when a right clap was followed by a guess. */
  guess: {
    stolen: boolean;
    /** Guessing players whose locked pick was the clapper team's word when the guess ended. */
    lockedRightIds: string[];
  } | null;
  /** Set when a clapper ended the round by naming a word. */
  wordGuess?: ClapperWordGuess | null;
  /** Set when wrong claps left this team too small to clap. */
  shortTeam?: TeamId | null;
}

/**
 * Pure round scoring: facts in, one line per point change out (zero point lines are left out). Wrong clap penalties
 * are included here too; the server pays them as they happen and the rest at round end.
 */
export function scoreRound(facts: RoundFacts): ScoreLine[] {
  const P = YIP_YAP_POINTS;
  const teamOf = new Map(facts.players.map((p) => [p.id, p.team]));
  const lines: ScoreLine[] = [];
  const paidDecoys = new Set<string>();
  const add = ({ playerId, source, reason }: { playerId: string; source: PointSource; reason: string }) => {
    if (P[source] === 0) return;
    lines.push({ playerId, source, points: P[source], reason });
  };

  for (const clap of facts.claps) {
    if (clap.right) continue;
    const clapperTeam = teamOf.get(clap.clapperId);
    add({ playerId: clap.clapperId, source: 'wrongClapClapper', reason: 'Clapped wrong' });
    for (const id of clap.selectedIds) {
      if (teamOf.get(id) === clapperTeam || paidDecoys.has(id)) continue;
      paidDecoys.add(id);
      add({ playerId: id, source: 'wrongClapDecoy', reason: 'Fooled an opposing clapper' });
    }
    for (const p of facts.players) {
      if (p.team !== clapperTeam)
        add({ playerId: p.id, source: 'wrongClapOpponent', reason: 'An opponent clapped wrong' });
    }
  }

  if (facts.shortTeam) {
    for (const p of facts.players) {
      if (p.team !== facts.shortTeam)
        add({ playerId: p.id, source: 'teamShortWinner', reason: 'The other team ran out of players' });
    }
    return lines;
  }

  if (facts.wordGuess) {
    const { clapperId, right } = facts.wordGuess;
    if (right) add({ playerId: clapperId, source: 'wordGuessRightClapper', reason: "Named the other team's word" });
    else add({ playerId: clapperId, source: 'wordGuessWrongClapper', reason: "Missed the other team's word" });
    return lines;
  }

  const rightClap = facts.claps.find((c) => c.right);
  if (!rightClap || !facts.guess) return lines;
  const clapperTeam = teamOf.get(rightClap.clapperId);
  const named = new Set(rightClap.selectedIds);
  const clapperTeamMembers = facts.players.filter((p) => p.team === clapperTeam);

  if (facts.guess.stolen) {
    add({ playerId: rightClap.clapperId, source: 'stolenClapper', reason: 'Clapped right, word stolen' });
    for (const id of rightClap.selectedIds)
      add({ playerId: id, source: 'stolenNamed', reason: 'Named by the clapper' });
    const lockedRight = new Set(facts.guess.lockedRightIds);
    for (const p of facts.players) {
      if (p.team === clapperTeam) continue;
      add({ playerId: p.id, source: 'stealTeam', reason: 'Your team stole the word' });
      if (lockedRight.has(p.id))
        add({ playerId: p.id, source: 'stealLockedBonus', reason: 'Locked in the right word' });
    }
    return lines;
  }

  add({ playerId: rightClap.clapperId, source: 'clapWonClapper', reason: 'Clapped right, word kept' });
  for (const p of clapperTeamMembers) {
    if (p.id === rightClap.clapperId) continue;
    if (named.has(p.id)) add({ playerId: p.id, source: 'clapWonNamed', reason: 'Named by the clapper' });
    else add({ playerId: p.id, source: 'clapWonTeammate', reason: "Your teammate's clap won" });
  }
  return lines;
}

/** Every client action is acknowledged with this. */
export type ActionResult = { ok: true } | { ok: false; message: string };
export type ActionAck = (result: ActionResult) => void;

export const YipYapEvent = {
  /** Any player deals the first round from the lobby. */
  StartRound: 'yip-yap:startRound',
  /** Host only: swap a round with bad words for a fresh deal. Nothing in the old one counts. */
  RedealRound: 'yip-yap:redealRound',
  /** A player who is not out claims the clap. First request wins. */
  Clap: 'yip-yap:clap',
  /** The clapper toggles one player in or out of their pick. */
  ToggleTeammate: 'yip-yap:toggleTeammate',
  /** The clapper locks in their pick; the server judges it. */
  LockClap: 'yip-yap:lockClap',
  /** The clapper names the other team's word instead of picking teammates. Right or wrong, the round ends. */
  ClapperGuessWord: 'yip-yap:clapperGuessWord',
  /** A guessing player picks a word (clears their lock). */
  PickWord: 'yip-yap:pickWord',
  /** A guessing player locks in their current pick. */
  LockGuess: 'yip-yap:lockGuess',
  /** Ready (or not) for the next round, on the round result screen. */
  SetReady: 'yip-yap:setReady',
  /** Host only: back to the lobby from the round result screen. */
  BackToLobby: 'yip-yap:backToLobby',
  /** Host only lobby settings. */
  UpdateSettings: 'settings:update',

  RoundStarted: 'yip-yap:roundStarted',
  /** The public round state changed mid round. */
  RoundUpdated: 'yip-yap:roundUpdated',
  RoundEnded: 'yip-yap:roundEnded',
  ReadyUpdated: 'yip-yap:readyUpdated',
  NewRound: 'yip-yap:newRound',
  SettingsUpdated: 'settings:updated',
} as const;

export type YipYapEvent = (typeof YipYapEvent)[keyof typeof YipYapEvent];

export type EmptyPayload = Record<string, never>;

export interface ToggleTeammatePayload {
  playerId: string;
}

export interface PickWordPayload {
  word: string;
}

export interface ClapperGuessWordPayload {
  word: string;
}

export interface SetReadyPayload {
  ready: boolean;
}

export interface UpdateSettingsPayload {
  timerSeconds?: number;
  /** A number sets the claim size for the current head count; null means Auto. */
  claimSize?: number | null;
}

export interface RoundStartedPayload {
  public: PublicRoundState;
  private: PrivateRoundState;
  /** Roster as of round start, carrying inRound. Teams stay hidden until GAME_OVER. */
  players: YipYapPlayerDTO[];
  /** Includes this round. */
  roundsPlayed: number;
}

export interface RoundUpdatedPayload {
  public: PublicRoundState;
  /** Roster, so a wrong clapper's public penalty shows at once. */
  players: YipYapPlayerDTO[];
}

export interface RoundEndedPayload {
  reveal: FullReveal;
  players: YipYapPlayerDTO[];
}

export interface ReadyUpdatedPayload {
  readyIds: string[];
}

export interface SettingsUpdatedPayload {
  settings: YipYapSettings;
}

export interface YipYapRejoinGame {
  phase: YipYapPhase;
  public?: PublicRoundState | null;
  private?: PrivateRoundState | null;
  reveal?: FullReveal | null;
  readyIds?: string[];
}

export interface YipYapClientToServerEvents {
  [YipYapEvent.StartRound]: (payload: EmptyPayload, ack?: ActionAck) => void;
  [YipYapEvent.RedealRound]: (payload: EmptyPayload, ack?: ActionAck) => void;
  [YipYapEvent.Clap]: (payload: EmptyPayload, ack?: ActionAck) => void;
  [YipYapEvent.ToggleTeammate]: (payload: ToggleTeammatePayload, ack?: ActionAck) => void;
  [YipYapEvent.LockClap]: (payload: EmptyPayload, ack?: ActionAck) => void;
  [YipYapEvent.ClapperGuessWord]: (payload: ClapperGuessWordPayload, ack?: ActionAck) => void;
  [YipYapEvent.PickWord]: (payload: PickWordPayload, ack?: ActionAck) => void;
  [YipYapEvent.LockGuess]: (payload: EmptyPayload, ack?: ActionAck) => void;
  [YipYapEvent.SetReady]: (payload: SetReadyPayload, ack?: ActionAck) => void;
  [YipYapEvent.BackToLobby]: (payload: EmptyPayload, ack?: ActionAck) => void;
  [YipYapEvent.UpdateSettings]: (payload: UpdateSettingsPayload, ack?: ActionAck) => void;
}

export interface YipYapServerToClientEvents {
  [YipYapEvent.RoundStarted]: (payload: RoundStartedPayload) => void;
  [YipYapEvent.RoundUpdated]: (payload: RoundUpdatedPayload) => void;
  [YipYapEvent.RoundEnded]: (payload: RoundEndedPayload) => void;
  [YipYapEvent.ReadyUpdated]: (payload: ReadyUpdatedPayload) => void;
  [YipYapEvent.NewRound]: () => void;
  [YipYapEvent.SettingsUpdated]: (payload: SettingsUpdatedPayload) => void;
}
