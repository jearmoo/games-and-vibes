import { motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';
import { InterferenceMode, InterferenceRole } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { teamName, useGameStore } from '../store';
import RoundBanner from './RoundBanner';
import SpectatorWaiting from './SpectatorWaiting';
import ClueList from './ClueList';
import SecretCard from './SecretCard';
import StepVoteButton, { StepVoteCount } from './StepVoteButton';

function guessingTeam(game: InterferenceGameView): string | null {
  return game.mode === InterferenceMode.TEAMS && game.guesserTeam !== null ? teamName(game.guesserTeam) : null;
}

function reviewHint(game: InterferenceGameView): string {
  if (game.canToggle) {
    return 'Matching clues and plurals already cancelled each other. Tap a clue to cancel a near match, or tap again to restore it.';
  }
  const team = guessingTeam(game);
  if (team) return `Only ${team} can cancel or restore clues. You are watching.`;
  return 'Clue givers are cancelling near matches. You are watching.';
}

function lockInBlockedReason(game: InterferenceGameView): string {
  const team = guessingTeam(game);
  return `Only ${team ?? 'the clue givers'} can vote to lock in.`;
}

export default function ReviewScreen({ game }: { game: InterferenceGameView }) {
  if (game.myRole === InterferenceRole.GUESSER) return <GuesserWaiting game={game} />;
  if (game.myRole === InterferenceRole.SPECTATOR) return <SpectatorWaiting game={game} />;

  const { toggleClue, lockIn } = useGameStore.getState();
  const clues = game.clues!;
  const surviving = clues.filter((c) => !c.cancelled).length;

  return (
    <motion.div {...fadeInMotion} className="pinned-screen h-full flex flex-col p-4 gap-3 max-w-xl mx-auto w-full">
      <RoundBanner game={game} title="Review the clues" />

      <div className="text-gray-400 text-xs text-center">{reviewHint(game)}</div>

      <div className="pinned-list flex-1 min-h-0 overflow-auto">
        {clues.length === 0 ? (
          <div className="text-center text-gray-600 py-8">Nobody sent a clue this round</div>
        ) : (
          <ClueList
            clues={clues}
            markDuplicates
            onToggle={game.canToggle ? (authorId) => toggleClue({ authorId }) : undefined}
          />
        )}
      </div>

      <SecretCard game={game} compact />

      <div className="space-y-2">
        <div className="text-center text-gray-400 text-xs" aria-live="polite">
          {clues.length === 0
            ? `Lock in and ${game.guesserName} guesses with no clues.`
            : `${surviving} of ${clues.length} clues will reach ${game.guesserName}`}
        </div>
        {game.canLockIn ? (
          <StepVoteButton vote={game.stepVote!} label="Lock In" votedLabel="Locked In" onVote={lockIn} />
        ) : (
          <>
            <div className="w-full py-3 text-center text-gray-500 text-xs rounded-2xl border border-white/5">
              {lockInBlockedReason(game)}
            </div>
            <StepVoteCount vote={game.stepVote!} />
          </>
        )}
      </div>
    </motion.div>
  );
}

function GuesserWaiting({ game }: { game: InterferenceGameView }) {
  return (
    <motion.div {...fadeInMotion} className="min-h-full flex flex-col p-4 gap-6 max-w-xl mx-auto w-full">
      <RoundBanner game={game} title="Clues in review" />
      <div className="glass-card rounded-2xl p-8 border border-white/5 w-full text-center">
        <div className="text-[10px] uppercase tracking-wider text-gray-500">Clues sent</div>
        <div className="font-display text-5xl text-white mt-1 tabular-nums">{game.clueCount}</div>
        <div className="text-gray-500 text-sm mt-3">
          The others are cancelling matching clues. You see whatever survives in a moment.
        </div>
      </div>
      <div className="text-center text-gray-600 text-xs tracking-wider animate-pulse-slow">Waiting for clues...</div>
      <StepVoteCount vote={game.stepVote!} />
    </motion.div>
  );
}
