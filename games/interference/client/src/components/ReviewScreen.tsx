import { motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';
import { InterferenceMode, InterferenceRole } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { useMoreBelow } from '../more-below';
import { teamName, useGameStore } from '../store';
import RoundBanner from './RoundBanner';
import SpectatorWaiting from './SpectatorWaiting';
import ClueWords from './ClueWords';
import SecretCard from './SecretCard';
import StepVoteButton, { StepVoteCount } from './StepVoteButton';

function guessingTeam(game: InterferenceGameView): string | null {
  return game.mode === InterferenceMode.TEAMS && game.guesserTeam !== null ? teamName(game.guesserTeam) : null;
}

/** What this screen is for, in one line: what to tap, or who is deciding for a viewer who cannot. */
function reviewPurpose(game: InterferenceGameView): string {
  if (game.canToggle) return 'Tap clues that are too alike to cancel them';
  return `${guessingTeam(game) ?? 'The clue givers'} can cancel clues that are too alike`;
}

export default function ReviewScreen({ game }: { game: InterferenceGameView }) {
  const { ref: moreRef, moreBelow } = useMoreBelow<HTMLDivElement>();
  if (game.myRole === InterferenceRole.GUESSER) return <GuesserWaiting game={game} />;
  if (game.myRole === InterferenceRole.SPECTATOR) return <SpectatorWaiting game={game} />;

  const { toggleClue, lockIn } = useGameStore.getState();
  const clues = game.clues!;
  return (
    <motion.div {...fadeInMotion} className="pinned-screen h-full flex flex-col p-4 gap-3 max-w-xl mx-auto w-full">
      <RoundBanner game={game} />

      <p className="text-sm text-foam">{reviewPurpose(game)}</p>

      <motion.div ref={moreRef} layoutScroll className={`pinned-list flex-1 min-h-[7rem] overflow-y-auto ${moreBelow}`}>
        {clues.length === 0 ? (
          <div className="py-6 text-center text-foam text-2xl font-light">Nobody sent a clue this round</div>
        ) : (
          <ClueWords
            clues={clues}
            waves
            markDuplicates
            onToggle={game.canToggle ? (authorId) => toggleClue({ authorId }) : undefined}
          />
        )}
      </motion.div>

      <SecretCard game={game} compact />

      {game.canLockIn ? (
        <StepVoteButton vote={game.stepVote!} label="Lock in" votedLabel="Locked in, tap to undo" onVote={lockIn} />
      ) : (
        <StepVoteCount vote={game.stepVote!} />
      )}
    </motion.div>
  );
}

function GuesserWaiting({ game }: { game: InterferenceGameView }) {
  return (
    <motion.div {...fadeInMotion} className="min-h-full flex flex-col p-4 gap-6 max-w-xl mx-auto w-full">
      <RoundBanner game={game} title="Clues in review" />
      <div className="w-full text-center">
        <div className="text-mist text-xs">Clues sent</div>
        <div className="text-6xl font-light text-foam mt-1 tabular-nums">{game.clueCount}</div>
        <p className="text-mist text-sm mt-3">
          The others are cancelling matching clues. You see whatever survives in a moment.
        </p>
      </div>
      <StepVoteCount vote={game.stepVote!} />
    </motion.div>
  );
}
