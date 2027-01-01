import { InterferencePhase } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';
import ClueGivers from './ClueGivers';
import RoundBanner from './RoundBanner';

/** Mid round joiners sit the round out: the server sends them no word and no clues until the reveal. */
export default function SpectatorWaiting({ game }: { game: InterferenceGameView }) {
  return (
    <motion.div {...fadeInMotion} className="pinned-screen h-full flex flex-col p-4 gap-6 max-w-xl mx-auto w-full">
      <RoundBanner game={game} title="Round in progress" />
      <div className="w-full text-center space-y-2">
        <div className="text-xl font-light text-foam">You joined mid round</div>
        <p className="text-mist text-sm">
          You see the word and the clues at the reveal, and you play from the next round.
        </p>
      </div>
      {game.phase === InterferencePhase.CLUING && <ClueGivers game={game} />}
    </motion.div>
  );
}
