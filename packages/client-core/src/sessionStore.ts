import { clientLogger } from './clientLogger.js';

export interface SessionData {
  roomCode: string;
  playerId: string;
  playerName: string;
  expiresAt?: number;
}

/**
 * Session persistence is best effort: localStorage throws in some private modes and when the quota is full, and a
 * failed save or clear must never stop a join or a Leave from reaching client state.
 */
function tryStorage<T>({ action, key, run }: { action: string; key: string; run: () => T }): T | null {
  try {
    return run();
  } catch (error) {
    clientLogger.warn('session', `Session ${action} failed`, { key, error: String(error) });
    return null;
  }
}

export function saveSession(key: string, data: SessionData): void {
  tryStorage({ action: 'save', key, run: () => localStorage.setItem(key, JSON.stringify(data)) });
}

export function loadSession(key: string, now = Date.now()): SessionData | null {
  const saved = tryStorage({ action: 'load', key, run: () => localStorage.getItem(key) });
  if (!saved) return null;
  try {
    const parsed = JSON.parse(saved);
    if (
      typeof parsed?.roomCode !== 'string' ||
      typeof parsed?.playerId !== 'string' ||
      typeof parsed?.playerName !== 'string' ||
      !parsed.roomCode ||
      !parsed.playerId ||
      !parsed.playerName
    ) {
      return null;
    }
    if (parsed.expiresAt !== undefined) {
      if (typeof parsed.expiresAt !== 'number' || !Number.isFinite(parsed.expiresAt)) return null;
      if (parsed.expiresAt <= now) {
        clearSession(key);
        return null;
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearSession(key: string): void {
  tryStorage({ action: 'clear', key, run: () => localStorage.removeItem(key) });
}
