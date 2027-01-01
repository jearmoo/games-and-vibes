import { useId, useLayoutEffect, useRef } from 'react';

/** The colours a wave may take. Sun is constructive or right, coral is destructive, wrong or offline. */
export const WAVE_TONES = {
  crest: '143, 227, 220',
  foam: '238, 250, 247',
  haze: '143, 181, 177',
  sun: '255, 209, 102',
  coral: '255, 138, 122',
} as const;
export type WaveTone = keyof typeof WAVE_TONES;

export interface WaveLineSpec {
  /** The text the wave is made from: a player's name. */
  shape: string;
  /** A tone name, or a hex colour such as a team colour. */
  tone: WaveTone | `#${string}`;
  /** Whether the wave is moving. Off draws nothing, unless `flat`. */
  on: boolean;
  /** Draws a still, straight line: a cancelled clue, or a player who is offline. */
  flat?: boolean;
  /** The row is scrolled out of sight: nothing is drawn for it, but it keeps its part in the signal. */
  unseen?: boolean;
  /**
   * At a result, this wave's part in the signal. Above 0 it runs with the secret word's wave and adds that much. Below
   * 0 it runs against the word and takes that much away. 0 joins the sum as itself, lined up with nothing. Left out,
   * the wave is not part of the signal.
   */
  signal?: number;
}

export interface LiveLine {
  spec: WaveLineSpec;
  el: HTMLElement | null;
  level: number;
  flatLevel: number;
  /** 1 while the row is in sight, easing to 0 when it scrolls out. */
  seen: number;
  /** Last known vertical centre, kept so a line can fade out after its row is gone. */
  y: number;
}

export interface SignalSpec {
  /** The secret word: clues line up with its wave, or against it. */
  word: string;
  /** How many clues were helping. The signal reaches full height only when all of them count and nothing opposes. */
  helpers: number;
  tone: WaveTone;
}

/** Everything the canvas draws. Plain module state: the canvas reads it every frame, React never re-renders for it. */
export const waveLines = new Map<string, LiveLine>();
export const signal: { spec: SignalSpec | null; el: HTMLElement | null } = { spec: null, el: null };

/**
 * Put inside a `relative` row: a wave made from `shape` runs behind that row, across the whole screen. The row's text
 * stays in front. Purely decoration, so it never carries information on its own.
 */
export function WaveBehind(spec: WaveLineSpec) {
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const live = waveLines.get(id) ?? { spec, el: null, level: 0, flatLevel: 0, seen: 1, y: 0 };
    live.spec = spec;
    live.el = ref.current;
    waveLines.set(id, live);
  });
  useLayoutEffect(
    () => () => {
      // The row is gone: the canvas lets the line die away where it last was, then drops it.
      const live = waveLines.get(id);
      if (live) live.el = null;
    },
    [id],
  );
  return <span ref={ref} aria-hidden="true" className="absolute inset-0 pointer-events-none" />;
}

/** The space where a result's signal is drawn: every revealed clue added together. Give it a height. */
export function SignalWave({ className, ...spec }: SignalSpec & { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    signal.spec = spec;
    signal.el = ref.current;
  });
  useLayoutEffect(
    () => () => {
      signal.spec = null;
      signal.el = null;
    },
    [],
  );
  return <div ref={ref} aria-hidden="true" className={className} />;
}
