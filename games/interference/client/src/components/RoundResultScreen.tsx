import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';
import { RESULT_HOLD_MS } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { useGameStore } from '../store';
import RoundSummary from './RoundSummary';

const RESULT_HOLD_SECONDS = RESULT_HOLD_MS / 1000;

/** Next unlocks RESULT_HOLD_MS after the result appears, so everyone sees the reveal. The server ignores an earlier tap too. */
export default function RoundResultScreen({ game }: { game: InterferenceGameView }) {
  const nextRound = useGameStore((s) => s.nextRound);
  const [secondsLeft, setSecondsLeft] = useState(RESULT_HOLD_SECONDS);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  const label = game.isLastRound ? 'See Final Scores' : 'Next Round';
  const waiting = secondsLeft > 0;

  return (
    <motion.div {...fadeInMotion} className="pinned-screen h-full flex flex-col p-4 gap-3 max-w-xl mx-auto w-full">
      <div className="pinned-list flex-1 min-h-0 overflow-auto">
        <RoundSummary game={game} result={game.result!} />
      </div>
      <button
        onClick={nextRound}
        disabled={waiting}
        className="btn-primary w-full py-4 rounded-2xl text-white font-display text-lg tracking-wider disabled:opacity-40 disabled:shadow-none transition-all active:scale-[0.97] tabular-nums"
      >
        {waiting ? `${label} in ${secondsLeft}` : label}
      </button>
    </motion.div>
  );
}
