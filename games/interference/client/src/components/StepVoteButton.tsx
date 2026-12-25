import type { StepVote } from '@games/interference-shared';

/**
 * One vote to move the game on, with the count so far on the button. It stays pressed in while the viewer's vote is in,
 * and tapping again takes the vote back. The step happens once half of the voters agree.
 */
export default function StepVoteButton({
  vote,
  label,
  votedLabel = label,
  disabled = false,
  onVote,
}: {
  vote: StepVote;
  label: string;
  votedLabel?: string;
  disabled?: boolean;
  onVote: (args: { ready: boolean }) => void;
}) {
  return (
    <div className="space-y-2">
      <button
        onClick={() => onVote({ ready: !vote.voted })}
        disabled={disabled}
        aria-pressed={vote.voted}
        className={`w-full min-h-[60px] px-5 py-3 rounded-2xl font-display text-lg tracking-wider flex items-center justify-center gap-3 disabled:opacity-40 disabled:shadow-none transition-all tabular-nums ${
          vote.voted
            ? 'scale-[0.97] bg-emerald-500/15 border-2 border-emerald-500/60 text-emerald-300 shadow-[inset_0_3px_10px_rgba(0,0,0,0.5)]'
            : 'btn-primary text-white active:scale-[0.97]'
        }`}
      >
        <span>{vote.voted ? `✓ ${votedLabel}` : label}</span>
        <span
          className={`px-2.5 py-0.5 rounded-full text-base ${vote.voted ? 'bg-emerald-500/20' : 'bg-black/25'}`}
          aria-label={`${vote.votes} of ${vote.needed} votes needed`}
        >
          {vote.votes}/{vote.needed}
        </span>
      </button>
      <div className="text-center text-gray-400 text-xs tabular-nums" aria-live="polite">
        {vote.voted ? `${votesLeft(vote)}. Tap again to undo` : votesLeft(vote)}
      </div>
    </div>
  );
}

function votesLeft(vote: StepVote): string {
  const left = Math.max(0, vote.needed - vote.votes);
  return `${left} more ${left === 1 ? 'vote' : 'votes'} needed`;
}

/** The count for players who have no vote on this step. */
export function StepVoteCount({ vote }: { vote: StepVote }) {
  return (
    <div className="text-center text-gray-400 text-xs tabular-nums" aria-live="polite">
      {vote.votes} of {vote.needed} votes to lock in
    </div>
  );
}
