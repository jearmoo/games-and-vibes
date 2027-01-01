import type { StepVote } from '@games/interference-shared';
import FadingText from './FadingText';

/**
 * One vote to move the game on, with the count so far on the button. It stays outlined while the viewer's vote is in,
 * and tapping again takes the vote back, which the label says. The step happens once half of the voters agree.
 */
export default function StepVoteButton({
  vote,
  label,
  votedLabel = 'Ready, tap to undo',
  disabled = false,
  onVote,
}: {
  vote: StepVote;
  label: string;
  votedLabel?: string;
  disabled?: boolean;
  onVote: (args: { ready: boolean }) => void;
}) {
  const buttonLabel = vote.voted ? votedLabel : label;
  return (
    <button
      onClick={() => onVote({ ready: !vote.voted })}
      disabled={disabled}
      aria-pressed={vote.voted}
      className={`tank-btn ${
        vote.voted ? 'tank-btn-on' : 'tank-btn-solid'
      } flex w-full shrink-0 items-center justify-center gap-3 text-lg tabular-nums`}
    >
      <FadingText id={buttonLabel}>{buttonLabel}</FadingText>
      <span className="font-normal" aria-label={`${vote.votes} of ${vote.needed} votes needed`}>
        {vote.votes}/{vote.needed}
      </span>
    </button>
  );
}

/** The count for players who have no vote on this step. */
export function StepVoteCount({ vote }: { vote: StepVote }) {
  return (
    <div className="text-center text-mist text-xs tabular-nums" aria-live="polite">
      {vote.votes} of {vote.needed} votes to lock in
    </div>
  );
}
