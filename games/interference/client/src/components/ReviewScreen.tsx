import { useState } from 'react';
import { motion } from 'motion/react';
import { ConfirmModal, fadeInMotion } from '@games/client-core';
import { InterferenceMode, InterferenceRole } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { teamName, useGameStore, useIsHost } from '../store';
import RoundBanner from './RoundBanner';
import SpectatorWaiting from './SpectatorWaiting';
import ClueList from './ClueList';
import RoleReveal from './RoleReveal';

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
  if (team) return `Only ${team} or the host can lock in.`;
  return 'You cannot lock in this round.';
}

export default function ReviewScreen({ game }: { game: InterferenceGameView }) {
  if (game.myRole === InterferenceRole.GUESSER) return <GuesserWaiting game={game} />;
  if (game.myRole === InterferenceRole.SPECTATOR) return <SpectatorWaiting game={game} />;

  const { toggleClue } = useGameStore.getState();
  const clues = game.clues!;
  const surviving = clues.filter((c) => !c.cancelled).length;

  return (
    <motion.div {...fadeInMotion} className="pinned-screen h-full flex flex-col p-4 gap-3 max-w-xl mx-auto w-full">
      <RoundBanner game={game} title="Review the clues">
        <div className="text-gray-500 text-xs mt-1">
          Word: <span className="text-white font-semibold">{game.secretWord}</span>
        </div>
      </RoundBanner>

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

      {game.mode === InterferenceMode.SOLO && <RoleReveal game={game} compact />}

      <div className="space-y-2">
        <div className="text-center text-gray-400 text-xs" aria-live="polite">
          {clues.length === 0
            ? `Lock in and ${game.guesserName} guesses with no clues.`
            : `${surviving} of ${clues.length} clues will reach ${game.guesserName}`}
        </div>
        {game.canLockIn ? (
          <LockInButton game={game} />
        ) : (
          <div className="w-full py-3 text-center text-gray-500 text-xs rounded-2xl border border-white/5">
            {lockInBlockedReason(game)}
          </div>
        )}
      </div>
    </motion.div>
  );
}

/**
 * Lock In for whoever may press it. The guessing team locks in with one tap as the normal step; the host stepping in
 * for someone else (as an opponent or as the guesser) confirms first, since it ends the review for the others.
 */
function LockInButton({ game }: { game: InterferenceGameView }) {
  const host = useIsHost();
  const { lockIn } = useGameStore.getState();
  const [confirming, setConfirming] = useState(false);
  const override = host && !game.canToggle;

  return (
    <>
      <button
        onClick={override ? () => setConfirming(true) : lockIn}
        className="btn-primary w-full py-4 rounded-2xl text-white font-display text-lg tracking-wider transition-all active:scale-[0.97]"
      >
        {override ? 'Lock In as Host' : 'Lock In'}
      </button>
      {confirming && (
        <ConfirmModal
          title="Lock in the clues?"
          message={`This ends the review for everyone and shows ${game.guesserName} the clues that are not cancelled.`}
          confirmLabel="Lock In"
          onConfirm={() => {
            setConfirming(false);
            lockIn();
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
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
      {game.canLockIn && (
        <div className="mt-auto space-y-2">
          <div className="text-center text-gray-500 text-xs">
            As host you can lock in if the review is stuck. You will not see the clues before then.
          </div>
          <LockInButton game={game} />
        </div>
      )}
    </motion.div>
  );
}
