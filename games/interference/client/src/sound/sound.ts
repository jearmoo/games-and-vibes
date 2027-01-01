import { create } from 'zustand';

/**
 * Every sound in the game is a plain sine note, and every player has one. Notes are short: nothing is ever held
 * under a phase. Player notes come from an A major pentatonic scale spread so that no two neighbours are a tone apart,
 * which means any group of them sounds good together.
 */
const BASE_HZ = 55;
const PLAYER_RATIOS = [3, 4, 5, 20 / 3, 9, 12, 16, 20];
const LOW_NOTE_HZ = 110;
/** How far a destructive note sits off pitch on a wrong guess: a semitone. */
const CLASH = 1.0595;
const SOUND_PREFERENCE_KEY = 'interference:sound';

interface SoundState {
  on: boolean;
  toggle: () => void;
}

export const useSound = create<SoundState>((set, get) => ({
  on: localStorage.getItem(SOUND_PREFERENCE_KEY) !== 'off',
  toggle: () => {
    const on = !get().on;
    localStorage.setItem(SOUND_PREFERENCE_KEY, on ? 'on' : 'off');
    set({ on });
  },
}));

let context: AudioContext | null = null;

/** Browsers only allow sound after a tap. Call this from the first one. */
export function unlockSound(): void {
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
}

/** The pitch of the player in seat `seat` (their place in the room's player list). Past eight, an octave up. */
function playerHz(seat: number): number {
  const octave = Math.floor(seat / PLAYER_RATIOS.length);
  return BASE_HZ * PLAYER_RATIOS[seat % PLAYER_RATIOS.length] * Math.pow(2, Math.min(octave, 1));
}

/** One note: quick attack, holds for `hold` seconds, then dies away over `tail`. Silent when sound is off or locked. */
function note({ hz, peak, hold = 0, tail = 0.7 }: { hz: number; peak: number; hold?: number; tail?: number }): void {
  if (!useSound.getState().on || !context || context.state !== 'running') return;
  const start = context.currentTime + 0.02;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.value = hz;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(peak, start + 0.015);
  gain.gain.setValueAtTime(peak, start + 0.015 + hold);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.015 + hold + tail);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + hold + tail + 0.1);
}

/** A clue lands: that player's note, once, with the clues already in sounding softly under it. Always in tune. */
export function playClueIn({ seat, earlierSeats }: { seat: number; earlierSeats: number[] }): void {
  earlierSeats.forEach((earlier) => note({ hz: playerHz(earlier), peak: 0.04 }));
  note({ hz: playerHz(seat), peak: 0.16 });
}

/** At a result, a clue is revealed: its note joins and stays for `seconds`. `against` puts it off pitch. */
export function playRevealed({ seat, seconds, against }: { seat: number; seconds: number; against: boolean }): void {
  note({ hz: playerHz(seat) * (against ? CLASH : 1), peak: against ? 0.12 : 0.1, hold: seconds, tail: 1.2 });
}

/** A right guess: the chord lands on its low note and opens up. */
export function playLanding(): void {
  note({ hz: LOW_NOTE_HZ, peak: 0.14, hold: 2.2, tail: 1.6 });
  note({ hz: LOW_NOTE_HZ * 2, peak: 0.09, hold: 2.2, tail: 1.6 });
  note({ hz: LOW_NOTE_HZ * 4, peak: 0.04, hold: 2.2, tail: 1.6 });
}
