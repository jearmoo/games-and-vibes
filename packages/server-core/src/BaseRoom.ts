import type { BasePlayer, BasePlayerDTO, RoomSettings, RoomDTO } from './types.js';

/** Kicks and the host hand back, persisted with the room so a restart mid game does not lift a kick. */
export interface PersistedSeatRules {
  kickedIds?: string[];
  hostHandback?: { originalHostId: string; interimHostId: string } | null;
}

/** How names are compared everywhere a name is matched: surrounding whitespace and case do not count. */
export function normalizePlayerName(name: string): string {
  return name.trim().toLowerCase();
}

export abstract class BaseRoom<P extends BasePlayer = BasePlayer> {
  code: string;
  hostId: string;
  players: Map<string, P> = new Map();
  settings: RoomSettings;
  lastActivity: number = Date.now();
  /** Players kicked during the current game. Cleared by resetToLobby. */
  private kickedIds: Set<string> = new Set();
  /** Set while host sits with an interim player because the original host went offline. */
  private hostHandback: { originalHostId: string; interimHostId: string } | null = null;

  constructor(code: string, hostId: string, defaultSettings: RoomSettings) {
    this.code = code;
    this.hostId = hostId;
    this.settings = defaultSettings;
  }

  touch() {
    this.lastActivity = Date.now();
  }

  addPlayer(id: string, name: string, socketId: string): P {
    const player = { id, name, socketId, connected: true } as P;
    this.players.set(id, player);
    this.touch();
    return player;
  }

  /**
   * A player leaves or is kicked. During a game the seat stays as a soft removed record (so reveal and score screens
   * can still name them) with its socket cleared, so the socket's own disconnect that follows is ignored as stale.
   * Returns false when there is no such player.
   */
  removePlayer(id: string): boolean {
    const player = this.players.get(id);
    if (!player) return false;
    if (this.isGameActive()) {
      player.connected = false;
      player.removed = true;
      player.removedReason = 'left';
      player.socketId = '';
    } else {
      this.players.delete(id);
    }
    if (this.hostHandback?.originalHostId === id) this.hostHandback = null;
    this.onPlayerRemoved(id);
    this.touch();
    return true;
  }

  /** Host kick. A kick during a game also bars the player from rejoining until the room is back in the lobby. */
  kickPlayer(id: string): boolean {
    if (this.isGameActive() && this.players.has(id)) this.kickedIds.add(id);
    const removed = this.removePlayer(id);
    const seat = this.players.get(id);
    if (seat?.removed) seat.removedReason = 'kicked';
    return removed;
  }

  isKicked(id: string): boolean {
    return this.kickedIds.has(id);
  }

  /**
   * Server driven host move (host went offline, or host left mid game). Remembers who to hand host back to: an interim
   * host passing it on keeps the original; otherwise the outgoing host is remembered if still seated (offline), and a
   * host who left or was kicked is not. A handback the interim host has given away explicitly no longer matches hostId
   * and is replaced here.
   */
  handOffHost(newHostId: string): void {
    const pending = this.hostHandback;
    const outgoing = this.players.get(this.hostId);
    if (pending && pending.interimHostId === this.hostId) {
      this.hostHandback = { originalHostId: pending.originalHostId, interimHostId: newHostId };
    } else if (outgoing && !outgoing.removed) {
      this.hostHandback = { originalHostId: this.hostId, interimHostId: newHostId };
    } else {
      this.hostHandback = null;
    }
    this.hostId = newHostId;
  }

  /**
   * A rejoining player takes host back if host left them only because they were offline and nobody has explicitly
   * transferred it since. Returns whether host changed.
   */
  reclaimHost(playerId: string): boolean {
    const pending = this.hostHandback;
    if (!pending || pending.originalHostId !== playerId) return false;
    this.hostHandback = null;
    if (pending.interimHostId !== this.hostId) return false;
    this.hostId = playerId;
    return true;
  }

  /** Host chosen by a player (a host transfer). Ends any hand back for good. */
  transferHostTo(newHostId: string): void {
    this.hostHandback = null;
    this.hostId = newHostId;
  }

  /** Clears game state via the game's onResetToLobby and lifts every kick made during the game. */
  resetToLobby(): void {
    this.kickedIds.clear();
    this.onResetToLobby();
  }

  getActivePlayers(): P[] {
    return Array.from(this.players.values()).filter((p) => !p.removed);
  }

  getPlayer(id: string): P | undefined {
    return this.players.get(id);
  }

  getPlayerByName(name: string): P | undefined {
    const wanted = normalizePlayerName(name);
    return Array.from(this.players.values()).find((p) => normalizePlayerName(p.name) === wanted);
  }

  /** Players who left or were kicked mid game are not listed. Games that override playerDTOs map getActivePlayers too. */
  playerDTOs(): BasePlayerDTO[] {
    return this.getActivePlayers().map((p) => ({
      id: p.id,
      name: p.name,
      connected: p.connected,
    }));
  }

  toDTO(): RoomDTO {
    return {
      code: this.code,
      hostId: this.hostId,
      players: this.playerDTOs(),
      settings: { ...this.settings },
      phase: this.getPhase(),
    };
  }

  toJSON(): object {
    return {
      code: this.code,
      hostId: this.hostId,
      lastActivity: this.lastActivity,
      settings: this.settings,
      players: Array.from(this.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        connected: p.connected,
        disconnectedAt: p.disconnectedAt,
        removed: p.removed,
        removedReason: p.removedReason,
      })),
      ...this.serializeSeatRules(),
      ...this.serializeGameState(),
    };
  }

  /** Games that override toJSON spread this in, and call restoreSeatRules in fromJSON. */
  serializeSeatRules(): Required<PersistedSeatRules> {
    return { kickedIds: Array.from(this.kickedIds), hostHandback: this.hostHandback };
  }

  restoreSeatRules(data: PersistedSeatRules): void {
    this.kickedIds = new Set(data.kickedIds ?? []);
    this.hostHandback = data.hostHandback ?? null;
  }

  restorePlayers(data: {
    players?: Array<{
      id: string;
      name: string;
      removed?: boolean;
      removedReason?: 'left' | 'kicked';
      [key: string]: unknown;
    }>;
  }) {
    for (const p of data.players ?? []) {
      this.players.set(p.id, {
        id: p.id,
        name: p.name,
        socketId: '',
        connected: false,
        disconnectedAt: Date.now(),
        removed: p.removed ?? false,
        removedReason: p.removedReason,
      } as P);
    }
  }

  /** Override to clear game-specific role assignments on player removal */
  protected abstract onPlayerRemoved(playerId: string): void;

  /** Whether a game is actively in progress (not lobby/game-over) */
  abstract isGameActive(): boolean;

  /** Current phase string for DTO */
  abstract getPhase(): string | null;

  /** Serialize game-specific state for JSON persistence */
  abstract serializeGameState(): object;

  /** Clear game state for the return to lobby. Callers use resetToLobby, which also lifts kicks. */
  protected abstract onResetToLobby(): void;

  /** Clean up timers. Override if the game uses timers. */
  clearTimer(): void {}
}
