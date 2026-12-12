import type { MotionProps, Variants } from 'motion/react';

/** Shared entrance animations for every game (they replaced the preset's CSS fade-in, slide-up and score-pop keyframes, same durations and easing). Spread onto a motion element. */
export const fadeInMotion = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  transition: { duration: 0.3, ease: 'easeOut' },
} satisfies MotionProps;

export const slideUpMotion = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.4, ease: [0.16, 1, 0.3, 1] },
} satisfies MotionProps;

export const scorePopMotion = {
  initial: { opacity: 0, scale: 0.8 },
  animate: { opacity: 1, scale: 1 },
  transition: { duration: 0.4, ease: [0.34, 1.56, 0.64, 1] },
} satisfies MotionProps;

export type TimerUrgency = 'calm' | 'low' | 'critical' | 'final';

/** Tailwind's pulse easing */
const PULSE_EASE = [0.4, 0, 0.6, 1] as const;

const snap = { duration: 0 };

/** Low time effects on a countdown: slow pulse, fast pulse, then a shake for the final seconds. Set `animate` to a TimerUrgency. */
export const timerUrgencyVariants = {
  calm: { opacity: 1, x: 0, transition: snap },
  low: {
    opacity: [1, 0.5, 1],
    x: 0,
    transition: { opacity: { duration: 3, ease: PULSE_EASE, repeat: Infinity }, x: snap },
  },
  critical: {
    opacity: [1, 0.5, 1],
    x: 0,
    transition: { opacity: { duration: 2, ease: PULSE_EASE, repeat: Infinity }, x: snap },
  },
  final: {
    opacity: 1,
    x: [0, -8, 8, -4, 4, 0],
    transition: {
      opacity: snap,
      x: { duration: 0.5, ease: 'easeInOut', times: [0, 0.2, 0.4, 0.6, 0.8, 1], repeat: Infinity },
    },
  },
} satisfies Variants;

export function timerUrgency(remaining: number): TimerUrgency {
  if (remaining <= 3) return 'final';
  if (remaining <= 5) return 'critical';
  if (remaining <= 10) return 'low';
  return 'calm';
}
