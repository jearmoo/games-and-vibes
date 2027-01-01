import { useEffect, useRef } from 'react';
import { nameWave } from './name-wave';
import { WAVE_TONES, signal, waveLines, type LiveLine } from './wave-lines';

/** How far a wave travels each second, in wavelengths. Slow: the waves are a backdrop, not a meter. */
const DRIFT_PER_SECOND = 0.11;
const WAVELENGTHS_ACROSS = 2;
/** A wave is this tall above and below its row's middle, at most. */
const MAX_HEIGHT_PX = 22;
const EASE_PER_SECOND = 3;
const FRAME_MS = 1000 / 40;
/** At a result, how much of a clue's wave is the word's wave. The rest stays its author's own. */
const ALIGNED = 0.8;

const rgb = (tone: string): string => {
  if (tone in WAVE_TONES) return WAVE_TONES[tone as keyof typeof WAVE_TONES];
  const hex = tone.slice(1);
  return `${parseInt(hex.slice(0, 2), 16)}, ${parseInt(hex.slice(2, 4), 16)}, ${parseInt(hex.slice(4, 6), 16)}`;
};

/**
 * One fixed canvas behind the whole app. It draws a wave behind every row that holds a WaveBehind, and at a result the
 * signal: the revealed clues added up. With reduced motion the waves are drawn but stand still.
 */
export default function WaveField() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let clock = 0;
    let last = 0;
    let raf = 0;

    /** A line's height at x. With a word it leans toward that word's wave, or its mirror image. */
    const valueOf = ({ live, x, word }: { live: LiveLine; x: number; word: string | null }) => {
      const own = nameWave(live.spec.shape)(x * WAVELENGTHS_ACROSS + clock);
      const side = Math.sign(live.spec.signal ?? 0);
      if (!word || side === 0) return own;
      return ALIGNED * side * nameWave(word)(x * WAVELENGTHS_ACROSS + clock) + (1 - ALIGNED) * own;
    };
    /** How much a line weighs in the signal: a clue against the word can outweigh one clue with it. */
    const weightOf = (live: LiveLine) => Math.abs(live.spec.signal!) || 1;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < FRAME_MS) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!still) clock += dt * DRIFT_PER_SECOND;
      const ease = still ? 1 : 1 - Math.exp(-dt * EASE_PER_SECOND);

      const width = window.innerWidth;
      const height = window.innerHeight;
      const scale = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const stroke = ({
        y,
        amp,
        color,
        weight,
        value,
      }: {
        y: number;
        amp: number;
        color: string;
        weight: number;
        value: (x: number) => number;
      }) => {
        ctx.beginPath();
        for (let px = 0; px <= width; px += 2) {
          const yy = y - amp * value(px / width);
          if (px === 0) ctx.moveTo(px, yy);
          else ctx.lineTo(px, yy);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = weight;
        ctx.stroke();
      };

      const word = signal.spec?.word ?? null;
      for (const [id, live] of waveLines) {
        const showing = live.el !== null;
        live.level += ((showing && live.spec.on && !live.spec.flat ? 1 : 0) - live.level) * ease;
        live.flatLevel += ((showing && live.spec.flat ? 1 : 0) - live.flatLevel) * ease;
        live.seen += ((live.spec.unseen ? 0 : 1) - live.seen) * ease;
        if (live.el) {
          const box = live.el.getBoundingClientRect();
          live.y = box.top + box.height / 2;
        } else if (live.level < 0.01 && live.flatLevel < 0.01) {
          waveLines.delete(id);
          continue;
        }
        if (live.y < -40 || live.y > height + 40 || live.seen < 0.01) continue;
        const color = rgb(live.spec.tone);
        if (live.flatLevel > 0.01) {
          stroke({
            y: live.y,
            amp: 0,
            color: `rgba(${color}, ${0.4 * live.flatLevel * live.seen})`,
            weight: 1.5,
            value: () => 0,
          });
        }
        if (live.level > 0.01) {
          stroke({
            y: live.y,
            amp: MAX_HEIGHT_PX * live.level,
            color: `rgba(${color}, ${0.6 * Math.min(1, live.level * 2) * live.seen})`,
            weight: 1.5,
            value: (x) => valueOf({ live, x, word }),
          });
        }
      }

      if (signal.spec && signal.el) {
        const box = signal.el.getBoundingClientRect();
        const y = box.top + box.height / 2;
        const amp = box.height * 0.45;
        const counted = [...waveLines.values()].filter((live) => live.spec.signal !== undefined && live.level > 0.01);
        const helpers = Math.max(1, signal.spec.helpers);
        const strength = Math.min(
          1,
          Math.abs(counted.reduce((sum, live) => sum + live.level * live.spec.signal!, 0)) / helpers,
        );
        const spec = signal.spec;
        // The word's own wave, faint: what a perfect signal looks like.
        stroke({
          y,
          amp: amp * ALIGNED,
          color: `rgba(${WAVE_TONES.foam}, 0.16)`,
          weight: 1,
          value: (x) => nameWave(spec.word)(x * 1.5 + clock),
        });
        stroke({
          y,
          amp,
          color: `rgba(${WAVE_TONES[spec.tone]}, ${0.35 + 0.55 * strength})`,
          weight: 1.5 + 4 * strength,
          value: (x) =>
            counted.reduce(
              (sum, live) => sum + live.level * weightOf(live) * valueOf({ live, x: x * 0.75, word: spec.word }),
              0,
            ) / helpers,
        });
      }
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="fixed inset-0 w-full h-full pointer-events-none" />;
}
