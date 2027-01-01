export const SESSION_KEY = 'interference_session';

/** Same window the other games use: a disconnect longer than this drops the saved session instead of rejoining. */
export const RECONNECT_TIMEOUT_MS = 130_000;

/** Clue timer choices offered in the lobby. 0 means off. */
export const CLUE_TIMER_OPTIONS = [0, 30, 60, 90, 120, 180];

/** Guess timer choices offered in the lobby. 0 means off. */
export const GUESS_TIMER_OPTIONS = [0, 20, 30, 45, 60, 90];
