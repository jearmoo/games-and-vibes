import type { InterferenceGameView } from '@games/interference-shared';
import { motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';
import RoundBanner from './RoundBanner';

/** Mid round joiners sit the round out: the server sends them no word and no clues until the reveal. */
export default function SpectatorWaiting({ game }: { game: InterferenceGameView }) {
  return (
    <motion.div {...fadeInMotion} className="min-h-full flex flex-col p-4 gap-6 max-w-xl mx-auto w-full">
      <RoundBanner game={game} title="Round in progress" />
      <div className="glass-card rounded-2xl p-8 border border-white/5 w-full text-center">
        <div className="font-display text-2xl text-white tracking-wider mb-3">You joined mid round</div>
        <div className="text-gray-500 text-sm">
          {game.guesserName} is guessing. You see the word and the clues at the reveal, and you play from the next
          round.
        </div>
      </div>
    </motion.div>
  );
}
