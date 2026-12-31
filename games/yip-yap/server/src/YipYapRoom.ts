import { BaseRoom, logger } from '@games/server-core';
import type { PersistedSeatRules } from '@games/server-core';
import {
  YIP_YAP_POINTS,
  YipYapPhase,
  MIN_CLAIM_SIZE,
  effectiveClaimSize,
  guessMajority,
  isTeamShort,
  maxClaimSize,
  readyMajority,
  scoreRound,
  type ActionResult,
  type YipYapPlayer,
  type YipYapPlayerDTO,
  type YipYapRejoinGame,
  type YipYapRoomDTO,
  type YipYapSettings,
  type ClapRecord,
  type ClapperWordGuess,
  type FullReveal,
  type GuessPick,
  type OpenClap,
  type PrivateRoundState,
  type PublicRoundState,
  type RoundOutcome,
  type ScoreLine,
  type TeamId,
} from '@games/yip-yap-shared';
import { pickTeamWords, pickWords } from './wordbank.js';

/** Guessing state as stored: the public view adds the team word and eligible count. */
interface StoredGuessing {
  clapperId: string;
  namedIds: string[];
  team: TeamId;
  startedAt: number;
  timerSeconds: number;
  picks: Record<string, GuessPick>;
}

interface PersistedYipYapRoom extends PersistedSeatRules {
  code: string;
  hostId: string;
  lastActivity?: number;
  settings?: Partial<YipYapSettings>;
  players?: Array<{
    id: string;
    name: string;
    team?: TeamId;
    removed?: boolean;
    removedReason?: 'left' | 'kicked';
    points?: number;
  }>;
  phase?: string;
  words?: string[];
  teamWords?: Record<TeamId, string>;
  roundClaimSize?: number;
  claps?: ClapRecord[];
  clap?: OpenClap | null;
  guessing?: StoredGuessing | null;
  wordGuess?: ClapperWordGuess | null;
  shortTeam?: TeamId | null;
  outcome?: RoundOutcome | null;
  guessedWord?: string | null;
  scoreLines?: ScoreLine[];
  readyIds?: string[];
  roundsPlayed?: number;
}

const WORDS_PER_ROUND = 18;
const DEFAULT_TIMER_SECONDS = 60;
const MAX_TIMER_SECONDS = 3600;

const ok: ActionResult = { ok: true };
const fail = (message: string): ActionResult => ({ ok: false, message });

export class YipYapRoom extends BaseRoom<YipYapPlayer> {
  declare settings: YipYapSettings;
  phase: YipYapPhase = YipYapPhase.LOBBY;
  words: string[] = [];
  teamWords: Record<TeamId, string> = { 1: '', 2: '' };
  /** Teammates a clap needs this round, counting the clapper. Fixed at deal time. */
  roundClaimSize = MIN_CLAIM_SIZE;
  claps: ClapRecord[] = [];
  clap: OpenClap | null = null;
  guessing: StoredGuessing | null = null;
  /** Set when a clapper ended the round by naming a word. */
  wordGuess: ClapperWordGuess | null = null;
  /** Set when wrong claps left this team too small to clap: the other team won. */
  shortTeam: TeamId | null = null;
  outcome: RoundOutcome | null = null;
  guessedWord: string | null = null;
  scoreLines: ScoreLine[] = [];
  readyIds: string[] = [];
  roundsPlayed: number = 0;
  private guessTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(code: string, hostId: string) {
    super(code, hostId, { timerSeconds: DEFAULT_TIMER_SECONDS, claimSize: null, claimSizeHeadCount: null });
  }

  override addPlayer(id: string, name: string, socketId: string): YipYapPlayer {
    const player: YipYapPlayer = { id, name, socketId, connected: true, points: 0 };
    this.players.set(id, player);
    this.touch();
    return player;
  }

  override playerDTOs(): YipYapPlayerDTO[] {
    const includeTeam = this.phase === YipYapPhase.GAME_OVER;
    const includeInRound = this.phase === YipYapPhase.ROUND || this.phase === YipYapPhase.GAME_OVER;
    return this.getActivePlayers().map((p) => ({
      id: p.id,
      name: p.name,
      connected: p.connected,
      points: p.points,
      ...(includeTeam && p.team ? { team: p.team } : {}),
      ...(includeInRound ? { inRound: !!p.team } : {}),
    }));
  }

  override toDTO(): YipYapRoomDTO {
    return {
      code: this.code,
      hostId: this.hostId,
      players: this.playerDTOs(),
      settings: { ...this.settings },
      phase: this.phase,
      round: this.getPublicRoundState(),
      reveal: this.phase === YipYapPhase.GAME_OVER ? this.getFullReveal() : null,
      readyIds: [...this.readyIds],
      roundsPlayed: this.roundsPlayed,
    };
  }

  override toJSON(): object {
    return {
      code: this.code,
      hostId: this.hostId,
      lastActivity: this.lastActivity,
      settings: this.settings,
      players: Array.from(this.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        connected: p.connected,
        disconnectedAt: p.disconnectedAt,
        removed: p.removed,
        removedReason: p.removedReason,
        points: p.points,
      })),
      ...this.serializeSeatRules(),
      ...this.serializeGameState(),
    };
  }

  override restorePlayers(data: {
    players?: Array<{
      id: string;
      name: string;
      team?: TeamId;
      removed?: boolean;
      removedReason?: 'left' | 'kicked';
      points?: number;
    }>;
  }) {
    for (const p of data.players ?? []) {
      this.players.set(p.id, {
        id: p.id,
        name: p.name,
        team: p.team,
        socketId: '',
        connected: false,
        disconnectedAt: Date.now(),
        removed: p.removed ?? false,
        removedReason: p.removedReason,
        points: typeof p.points === 'number' && Number.isFinite(p.points) ? p.points : 0,
      });
    }
  }

  protected onPlayerRemoved(_playerId: string): void {
    // Round effects of a removal run in reconcileRoster, called by the handlers after every roster change
  }

  isGameActive(): boolean {
    return this.phase === YipYapPhase.ROUND;
  }

  getPhase(): string {
    return this.phase;
  }

  serializeGameState(): object {
    return {
      phase: this.phase,
      words: this.words,
      teamWords: this.teamWords,
      roundClaimSize: this.roundClaimSize,
      claps: this.claps,
      clap: this.clap,
      guessing: this.guessing,
      wordGuess: this.wordGuess,
      shortTeam: this.shortTeam,
      outcome: this.outcome,
      guessedWord: this.guessedWord,
      scoreLines: this.scoreLines,
      readyIds: this.readyIds,
      roundsPlayed: this.roundsPlayed,
    };
  }

  override clearTimer(): void {
    if (this.guessTimer) clearTimeout(this.guessTimer);
    this.guessTimer = undefined;
  }

  private clearRoundState(): void {
    this.clearTimer();
    this.words = [];
    this.teamWords = { 1: '', 2: '' };
    this.roundClaimSize = MIN_CLAIM_SIZE;
    this.claps = [];
    this.clap = null;
    this.guessing = null;
    this.wordGuess = null;
    this.shortTeam = null;
    this.outcome = null;
    this.guessedWord = null;
    this.scoreLines = [];
    this.readyIds = [];
    for (const p of this.players.values()) {
      p.team = undefined;
    }
  }

  protected onResetToLobby(): void {
    for (const [id, player] of this.players) {
      if (player.removed) this.players.delete(id);
    }
    this.phase = YipYapPhase.LOBBY;
    this.clearRoundState();
    this.touch();
  }

  connectedCount(): number {
    return this.getActivePlayers().filter((p) => p.connected).length;
  }

  /** Everyone in the room, online or not: a round deals to all of them, so the claim size counts them all. */
  seatedCount(): number {
    return this.getActivePlayers().length;
  }

  /** The claim size the lobby shows: explicit for the head count it was set at, else Auto. */
  lobbyClaimSize(): { value: number; auto: boolean } {
    return effectiveClaimSize({ settings: this.settings, playerCount: this.seatedCount() });
  }

  /**
   * An explicit claim size holds only for the head count it was chosen at: once someone joins or leaves it is Auto again.
   * Runs on roster changes outside a round (a connection blip mid round does not wipe the host's choice). Returns
   * whether the settings changed.
   */
  syncClaimSize(): boolean {
    if (this.phase === YipYapPhase.ROUND) return false;
    if (this.settings.claimSize === null) return false;
    if (this.settings.claimSizeHeadCount === this.seatedCount()) return false;
    this.settings.claimSize = null;
    this.settings.claimSizeHeadCount = null;
    return true;
  }

  updateSettings({
    playerId,
    timerSeconds,
    claimSize,
  }: {
    playerId: string;
    timerSeconds?: unknown;
    claimSize?: unknown;
  }): ActionResult {
    if (playerId !== this.hostId) return fail('Only the host can change settings.');
    if (this.phase === YipYapPhase.ROUND) return fail('Settings can change between rounds.');
    if (timerSeconds !== undefined) {
      const value = Math.floor(Number(timerSeconds));
      if (!Number.isFinite(value) || value < 0) return fail('That timer is not valid.');
      this.settings.timerSeconds = Math.min(MAX_TIMER_SECONDS, value);
    }
    if (claimSize === null) {
      this.settings.claimSize = null;
      this.settings.claimSizeHeadCount = null;
    } else if (claimSize !== undefined) {
      const count = this.seatedCount();
      const value = Number(claimSize);
      const max = maxClaimSize(count);
      if (!Number.isInteger(value) || value < MIN_CLAIM_SIZE || value > max) {
        return fail(`Claim size must be ${MIN_CLAIM_SIZE} to ${max} for ${count} players.`);
      }
      this.settings.claimSize = value;
      this.settings.claimSizeHeadCount = count;
    }
    this.touch();
    return ok;
  }

  /** Deals a round to every seated player. Callers check there are enough players. */
  startRound(): void {
    // Clears every team first, so a player who left last round is not carried into this round's reveal
    const lobbySize = this.lobbyClaimSize().value;
    this.clearRoundState();
    this.words = pickWords({ count: WORDS_PER_ROUND });
    this.teamWords = pickTeamWords({ words: this.words });
    this.assignTeams();
    const smallestTeam = Math.min(this.teamMembers(1).length, this.teamMembers(2).length);
    this.roundClaimSize = Math.max(MIN_CLAIM_SIZE, Math.min(lobbySize, smallestTeam));
    this.phase = YipYapPhase.ROUND;
    this.roundsPlayed += 1;
    this.touch();
  }

  canStartRound(): ActionResult {
    if (this.connectedCount() < 2) return fail('Need at least 2 connected players to start.');
    return ok;
  }

  private teamMembers(team: TeamId): YipYapPlayer[] {
    return Array.from(this.players.values()).filter((p) => p.team === team);
  }

  isOut(playerId: string): boolean {
    return this.claps.some((c) => !c.right && c.clapperId === playerId);
  }

  /** A dealt in, seated player of this round, or the reason they cannot act. */
  private roundPlayer(playerId: string): { player: YipYapPlayer } | { message: string } {
    if (this.phase !== YipYapPhase.ROUND) return { message: 'The round is over.' };
    const player = this.players.get(playerId);
    if (!player || player.removed) return { message: 'You are not in this room.' };
    if (!player.team) return { message: 'You are watching this round. You join the next one.' };
    return { player };
  }

  private nameOf(playerId: string): string {
    return this.players.get(playerId)?.name ?? 'Someone';
  }

  /** Players a clapper may pick: dealt in, seated, not out, not the clapper. */
  private pickableFor(clapperId: string): YipYapPlayer[] {
    return Array.from(this.players.values()).filter(
      (p) => p.team && !p.removed && p.id !== clapperId && !this.isOut(p.id),
    );
  }

  clapFor({ playerId }: { playerId: string }): ActionResult {
    const found = this.roundPlayer(playerId);
    if ('message' in found) return fail(found.message);
    if (this.isOut(playerId)) return fail('You are out this round.');
    if (this.clap) return fail(`${this.nameOf(this.clap.clapperId)} already clapped.`);
    if (this.guessing) return fail('A clap was right. The other team is guessing.');
    this.clap = { clapperId: playerId, selectedIds: [] };
    this.touch();
    return ok;
  }

  private openClapOf(playerId: string): { clap: OpenClap } | { message: string } {
    const found = this.roundPlayer(playerId);
    if ('message' in found) return found;
    if (!this.clap) return { message: 'Nobody has clapped.' };
    if (this.clap.clapperId !== playerId) return { message: `Only ${this.nameOf(this.clap.clapperId)} can pick.` };
    return { clap: this.clap };
  }

  toggleTeammate({ playerId, targetId }: { playerId: string; targetId: unknown }): ActionResult {
    const found = this.openClapOf(playerId);
    if ('message' in found) return fail(found.message);
    const { clap } = found;
    if (typeof targetId === 'string' && this.isOut(targetId)) {
      return fail(`${this.nameOf(targetId)} is out this round.`);
    }
    if (!this.pickableFor(playerId).some((p) => p.id === targetId)) return fail('Pick a player in this round.');
    const id = targetId as string;
    if (clap.selectedIds.includes(id)) {
      clap.selectedIds = clap.selectedIds.filter((s) => s !== id);
    } else {
      const needed = this.roundClaimSize - 1;
      if (clap.selectedIds.length >= needed) return fail(`You already picked ${needed}. Tap one to drop them first.`);
      clap.selectedIds = [...clap.selectedIds, id];
    }
    this.touch();
    return ok;
  }

  /** The clapper locks in their pick. Right opens the guess, wrong puts the clapper out. */
  lockClap({ playerId }: { playerId: string }): ActionResult {
    const found = this.openClapOf(playerId);
    if ('message' in found) return fail(found.message);
    const { clap } = found;
    const needed = this.roundClaimSize - 1;
    if (clap.selectedIds.length !== needed)
      return fail(`Pick ${needed} ${needed === 1 ? 'teammate' : 'teammates'} first.`);
    const clapper = this.players.get(playerId)!;
    const right = clap.selectedIds.every((id) => this.players.get(id)?.team === clapper.team);
    this.claps = [...this.claps, { clapperId: playerId, selectedIds: [...clap.selectedIds], right }];
    this.clap = null;
    this.touch();

    if (!right) {
      // Public at once: everyone saw the clap fail
      clapper.points += YIP_YAP_POINTS.wrongClapClapper;
      this.endIfTeamShort(clapper.team!);
      if (this.phase === YipYapPhase.ROUND) this.endIfAllOut();
      return ok;
    }
    const guessingTeam: TeamId = clapper.team === 1 ? 2 : 1;
    this.guessing = {
      clapperId: playerId,
      namedIds: [...clap.selectedIds],
      team: guessingTeam,
      startedAt: Date.now(),
      timerSeconds: this.settings.timerSeconds,
      picks: {},
    };
    this.resolveGuessIfDecided();
    return ok;
  }

  /** The clapper names the other team's word instead of picking teammates. Right or wrong, the round ends. */
  clapperGuessWord({ playerId, word }: { playerId: string; word: unknown }): ActionResult {
    const found = this.openClapOf(playerId);
    if ('message' in found) return fail(found.message);
    if (typeof word !== 'string' || !this.words.includes(word)) return fail('Pick a word from the list.');
    const team = this.players.get(playerId)!.team!;
    if (word === this.teamWords[team]) return fail("That is your own word. Pick the other team's.");
    const right = word === this.teamWords[team === 1 ? 2 : 1];
    this.wordGuess = { clapperId: playerId, team, word, right };
    this.endRound({ outcome: right ? 'word-named' : 'word-missed', guess: null });
    return ok;
  }

  /** Guessing team members still allowed to guess: dealt in, not out, not removed (connected or not). */
  private eligibleGuessers(): YipYapPlayer[] {
    const guessing = this.guessing;
    if (!guessing) return [];
    return this.teamMembers(guessing.team).filter((p) => !p.removed && !this.isOut(p.id));
  }

  private guesser(playerId: string): { guessing: StoredGuessing } | { message: string } {
    const found = this.roundPlayer(playerId);
    if ('message' in found) return found;
    const guessing = this.guessing;
    if (!guessing) return { message: 'Nobody is guessing right now.' };
    if (found.player.team !== guessing.team) return { message: 'Only the other team can guess.' };
    if (this.isOut(playerId)) return { message: 'You are out this round.' };
    return { guessing };
  }

  pickWord({ playerId, word }: { playerId: string; word: unknown }): ActionResult {
    const found = this.guesser(playerId);
    if ('message' in found) return fail(found.message);
    if (typeof word !== 'string' || !this.words.includes(word)) return fail('Pick a word from the list.');
    found.guessing.picks = { ...found.guessing.picks, [playerId]: { word, locked: false } };
    this.touch();
    return ok;
  }

  lockGuess({ playerId }: { playerId: string }): ActionResult {
    const found = this.guesser(playerId);
    if ('message' in found) return fail(found.message);
    const pick = found.guessing.picks[playerId];
    if (!pick) return fail('Tap a word first.');
    found.guessing.picks = { ...found.guessing.picks, [playerId]: { word: pick.word, locked: true } };
    this.touch();
    this.resolveGuessIfDecided();
    return ok;
  }

  /** Ends the guess once more than half of the eligible guessers locked the same word (or nobody can guess). */
  private resolveGuessIfDecided(): void {
    const guessing = this.guessing;
    if (!guessing) return;
    const eligible = this.eligibleGuessers();
    if (eligible.length === 0) {
      this.finishGuess({ guessedWord: null });
      return;
    }
    const needed = guessMajority(eligible.length);
    const counts = new Map<string, number>();
    for (const p of eligible) {
      const pick = guessing.picks[p.id];
      if (!pick?.locked) continue;
      const count = (counts.get(pick.word) ?? 0) + 1;
      counts.set(pick.word, count);
      if (count >= needed) {
        this.finishGuess({ guessedWord: pick.word });
        return;
      }
    }
  }

  /** The guess timer ran out with no majority: the guess fails. Returns whether the round ended. */
  expireGuess(): boolean {
    if (this.phase !== YipYapPhase.ROUND || !this.guessing) return false;
    this.finishGuess({ guessedWord: null });
    return true;
  }

  /** Arms the guess timer for the open guess (none if the timer is off). onExpire runs once the round has ended. */
  armGuessTimer(onExpire: () => void): void {
    this.clearTimer();
    const guessing = this.guessing;
    if (!guessing || guessing.timerSeconds <= 0) return;
    const remainingMs = guessing.startedAt + guessing.timerSeconds * 1000 - Date.now();
    this.guessTimer = setTimeout(
      () => {
        this.guessTimer = undefined;
        if (this.expireGuess()) onExpire();
      },
      Math.max(0, remainingMs),
    );
  }

  hasGuessTimer(): boolean {
    return this.guessTimer !== undefined;
  }

  private finishGuess({ guessedWord }: { guessedWord: string | null }): void {
    const guessing = this.guessing!;
    const clapperTeam: TeamId = guessing.team === 1 ? 2 : 1;
    const clapperWord = this.teamWords[clapperTeam];
    const stolen = guessedWord === clapperWord;
    const lockedRightIds = this.teamMembers(guessing.team)
      .filter((p) => guessing.picks[p.id]?.locked && guessing.picks[p.id]?.word === clapperWord)
      .map((p) => p.id);
    this.guessedWord = guessedWord;
    this.endRound({ outcome: stolen ? 'word-stolen' : 'word-kept', guess: { stolen, lockedRightIds } });
  }

  /** Wrong claps can leave a team without enough players for a clap: the other team wins the round. */
  private endIfTeamShort(team: TeamId): void {
    const dealt = this.teamMembers(team);
    const out = dealt.filter((p) => this.isOut(p.id)).length;
    if (!isTeamShort({ dealt: dealt.length, out, claimSize: this.roundClaimSize })) return;
    this.shortTeam = team;
    this.endRound({ outcome: 'team-short', guess: null });
  }

  /** Anyone still in can clap and name the other team's word, so the round only runs dry once everyone is out. */
  private endIfAllOut(): void {
    const seated = Array.from(this.players.values()).filter((p) => p.team && !p.removed);
    if (seated.some((p) => !this.isOut(p.id))) return;
    this.endRound({ outcome: 'all-out', guess: null });
  }

  /** Gives back the wrong clap penalties already paid this round, for a round that will not count. */
  private refundWrongClaps(): void {
    for (const clap of this.claps) {
      const clapper = this.players.get(clap.clapperId);
      if (!clap.right && clapper) clapper.points -= YIP_YAP_POINTS.wrongClapClapper;
    }
  }

  /**
   * Host only: drops a round whose words are bad so the caller can deal a new one with startRound. The dropped round
   * does not count: wrong clap penalties are refunded and the new deal keeps its round number.
   */
  voidRoundForRedeal({ playerId }: { playerId: string }): ActionResult {
    if (playerId !== this.hostId) return fail('Only the host can get new words.');
    if (this.phase !== YipYapPhase.ROUND) return fail('There is no round to replace.');
    const canStart = this.canStartRound();
    if (!canStart.ok) return canStart;
    this.refundWrongClaps();
    this.claps = [];
    this.roundsPlayed -= 1;
    return ok;
  }

  private endRound({
    outcome,
    guess,
  }: {
    outcome: RoundOutcome;
    guess: { stolen: boolean; lockedRightIds: string[] } | null;
  }): void {
    const dealt = Array.from(this.players.values()).filter((p): p is YipYapPlayer & { team: TeamId } => !!p.team);
    this.scoreLines = scoreRound({
      players: dealt.map((p) => ({ id: p.id, team: p.team })),
      claps: this.claps,
      guess,
      wordGuess: this.wordGuess,
      shortTeam: this.shortTeam,
    });
    for (const line of this.scoreLines) {
      // Wrong clap penalties were paid when the clap failed
      if (line.source === 'wrongClapClapper') continue;
      const player = this.players.get(line.playerId);
      if (player) player.points += line.points;
    }
    this.clearTimer();
    this.outcome = outcome;
    this.clap = null;
    this.guessing = null;
    this.readyIds = [];
    this.phase = YipYapPhase.GAME_OVER;
    this.touch();
    logger.info('game', 'Round ended', { room: this.code, outcome });
  }

  /**
   * Applies roster changes (leave, kick, disconnect) to an open round: a removed clapper's clap is dropped (MY CALL:
   * no penalty), removed players leave the pick, the guess majority is recounted, and the round ends if everyone left
   * seated is out. Safe to call any time.
   */
  reconcileRoster(): void {
    if (this.phase !== YipYapPhase.ROUND) return;
    const clap = this.clap;
    if (clap) {
      const clapper = this.players.get(clap.clapperId);
      const pickable = new Set(this.pickableFor(clap.clapperId).map((p) => p.id));
      if (!clapper || clapper.removed) {
        this.clap = null;
      } else {
        clap.selectedIds = clap.selectedIds.filter((id) => pickable.has(id));
      }
    }
    this.resolveGuessIfDecided();
    if (this.phase === YipYapPhase.ROUND) this.endIfAllOut();
  }

  setReady({ playerId, ready }: { playerId: string; ready: unknown }): ActionResult {
    if (this.phase !== YipYapPhase.GAME_OVER) return fail('The round is not over yet.');
    const player = this.players.get(playerId);
    if (!player || player.removed) return fail('You are not in this room.');
    if (typeof ready !== 'boolean') return fail('Ready must be on or off.');
    const others = this.readyIds.filter((id) => id !== playerId);
    this.readyIds = ready ? [...others, playerId] : others;
    this.touch();
    return ok;
  }

  /** More than half of the connected, seated players are ready (and a round can be dealt). */
  readyToDeal(): boolean {
    if (this.phase !== YipYapPhase.GAME_OVER) return false;
    const connected = this.getActivePlayers().filter((p) => p.connected);
    if (connected.length < 2) return false;
    const ready = connected.filter((p) => this.readyIds.includes(p.id)).length;
    return ready >= readyMajority(connected.length);
  }

  backToLobby({ playerId }: { playerId: string }): ActionResult {
    if (playerId !== this.hostId) return fail('Only the host can go back to the lobby.');
    if (this.phase !== YipYapPhase.GAME_OVER) return fail('The round is not over yet.');
    this.resetToLobby();
    return ok;
  }

  private assignTeams(): void {
    const active = this.getActivePlayers();
    if (active.length === 0) return;
    if (active.length === 1) {
      active[0].team = 1;
      return;
    }

    const shuffled = [...active];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    if (active.length >= 4) {
      const half = Math.ceil(shuffled.length / 2);
      shuffled.slice(0, half).forEach((p) => (p.team = 1));
      shuffled.slice(half).forEach((p) => (p.team = 2));
      return;
    }

    // 2 or 3 players: random per player, but guarantee at least one on each team
    for (const p of shuffled) {
      p.team = Math.random() < 0.5 ? 1 : 2;
    }
    const team1 = shuffled.filter((p) => p.team === 1);
    const team2 = shuffled.filter((p) => p.team === 2);
    if (team1.length === 0) shuffled[0].team = 1;
    else if (team2.length === 0) shuffled[0].team = 2;
  }

  getPublicRoundState(): PublicRoundState | null {
    if (this.phase !== YipYapPhase.ROUND) return null;
    const guessing = this.guessing;
    return {
      phase: this.phase,
      words: [...this.words],
      claimSize: this.roundClaimSize,
      claps: this.claps.map((c) => ({ clapperId: c.clapperId, right: c.right })),
      outIds: this.claps.filter((c) => !c.right).map((c) => c.clapperId),
      clap: this.clap ? { clapperId: this.clap.clapperId, selectedIds: [...this.clap.selectedIds] } : null,
      guessing: guessing
        ? {
            clapperId: guessing.clapperId,
            namedIds: [...guessing.namedIds],
            team: guessing.team,
            teamWord: this.teamWords[guessing.team],
            startedAt: guessing.startedAt,
            timerSeconds: guessing.timerSeconds,
            eligibleCount: this.eligibleGuessers().length,
            picks: { ...guessing.picks },
          }
        : null,
    };
  }

  getPrivateRoundStateFor({ playerId }: { playerId: string }): PrivateRoundState | null {
    if (this.phase !== YipYapPhase.ROUND) return null;
    const player = this.players.get(playerId);
    if (!player?.team) return null;
    return {
      team: player.team,
      secretWord: this.teamWords[player.team],
    };
  }

  getFullReveal(): FullReveal {
    const rightClap = this.claps.find((c) => c.right);
    return {
      outcome: this.outcome ?? 'all-out',
      clapperTeam: rightClap ? (this.players.get(rightClap.clapperId)?.team ?? null) : null,
      guessedWord: this.guessedWord,
      teamWords: { ...this.teamWords },
      claps: this.claps.map((c) => ({ ...c, selectedIds: [...c.selectedIds] })),
      wordGuess: this.wordGuess ? { ...this.wordGuess } : null,
      shortTeam: this.shortTeam,
      players: Array.from(this.players.values())
        .filter((p): p is YipYapPlayer & { team: TeamId } => !!p.team)
        .map((p) => ({ id: p.id, name: p.name, team: p.team, points: p.points })),
      scoreLines: [...this.scoreLines],
    };
  }

  /** Everything a (re)joining player needs to rebuild their screen. */
  buildRejoinState({ playerId }: { playerId: string }): YipYapRejoinGame | null {
    if (this.phase === YipYapPhase.LOBBY) return null;
    if (this.phase === YipYapPhase.ROUND) {
      return {
        phase: this.phase,
        public: this.getPublicRoundState(),
        private: this.getPrivateRoundStateFor({ playerId }),
      };
    }
    return { phase: this.phase, reveal: this.getFullReveal(), readyIds: [...this.readyIds] };
  }

  static fromJSON(data: unknown): YipYapRoom {
    const d = data as PersistedYipYapRoom;
    const room = new YipYapRoom(d.code, d.hostId);
    room.lastActivity = d.lastActivity ?? Date.now();
    room.settings = { ...room.settings, ...d.settings };
    const validPhases = Object.values(YipYapPhase) as string[];
    if (d.phase !== undefined && validPhases.includes(d.phase)) {
      room.phase = d.phase as YipYapPhase;
    } else {
      if (d.phase !== undefined) {
        logger.warn('game', 'fromJSON: invalid phase, falling back to LOBBY', { phase: d.phase });
      }
      room.phase = YipYapPhase.LOBBY;
    }
    room.words = d.words ?? [];
    room.teamWords = d.teamWords ?? { 1: '', 2: '' };
    room.roundClaimSize = d.roundClaimSize ?? MIN_CLAIM_SIZE;
    room.claps = d.claps ?? [];
    room.clap = d.clap ?? null;
    room.guessing = d.guessing ?? null;
    room.wordGuess = d.wordGuess ?? null;
    room.shortTeam = d.shortTeam ?? null;
    room.outcome = d.outcome ?? null;
    room.guessedWord = d.guessedWord ?? null;
    room.scoreLines = d.scoreLines ?? [];
    room.readyIds = d.readyIds ?? [];
    room.roundsPlayed = d.roundsPlayed ?? 0;
    room.restorePlayers({ players: d.players });
    room.restoreSeatRules(d);
    return room;
  }
}
