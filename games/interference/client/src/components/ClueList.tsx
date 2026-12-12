import { collidingClues } from '@games/interference-shared';
import { motion } from 'motion/react';
import type { ClueView } from '@games/interference-shared';
import TeamDot from './TeamDot';

/** Matches the Tailwind transition it replaced: 150ms, cubic-bezier(0.4, 0, 0.2, 1). */
const CLUE_CANCEL_TRANSITION = { duration: 0.15, ease: [0.4, 0, 0.2, 1] } as const;

interface ClueListProps {
  clues: ClueView[];
  /** When set, each clue becomes a button that flips its cancelled state. */
  onToggle?: (authorId: string) => void;
  /** Label clues that match another clue in the list (same word or a plural of it). */
  markDuplicates?: boolean;
  /** Bigger type for the guesser's view. */
  large?: boolean;
  /** SOLO reveal: clues by these authors get a saboteur tag. */
  saboteurIds?: string[];
  /** SOLO reveal: color every author by role (saboteur red, honest green), the way team dots work in TEAMS. */
  showRoles?: boolean;
}

export default function ClueList({
  clues,
  onToggle,
  markDuplicates = false,
  large = false,
  saboteurIds = [],
  showRoles = false,
}: ClueListProps) {
  // Same rule the server uses to auto cancel: identical clues and plural pairs.
  const duplicates = markDuplicates ? collidingClues(clues.map((c) => c.text)) : clues.map(() => false);

  return (
    <ul className="space-y-2">
      {clues.map((clue, index) => {
        const key = clue.authorId ?? `${clue.text}-${index}`;
        const duplicate = duplicates[index];
        const interactive = Boolean(onToggle && clue.authorId);
        const saboteur = clue.authorId !== undefined && saboteurIds.includes(clue.authorId);
        const body = (
          <ClueRow
            clue={clue}
            duplicate={duplicate}
            saboteur={saboteur}
            showRole={showRoles}
            large={large}
            interactive={interactive}
          />
        );
        return (
          <li key={key}>
            {interactive ? (
              <button
                type="button"
                onClick={() => onToggle!(clue.authorId!)}
                aria-pressed={clue.cancelled}
                aria-label={`${clue.text}, ${clue.cancelled ? 'cancelled, tap to restore' : 'tap to cancel'}`}
                className="w-full text-left"
              >
                {body}
              </button>
            ) : (
              body
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Who changed a clue by hand ("cancelled by Ana", "restored by Ana"), else the automatic duplicate or cancelled mark. */
function ClueMark({ clue, duplicate }: { clue: ClueView; duplicate: boolean }) {
  const tone = 'text-[10px] uppercase tracking-wider text-gray-500';
  if (clue.toggledByName !== undefined) {
    const color = clue.cancelled ? 'text-gray-500' : 'text-amber-400/90';
    return (
      <span className={`text-[10px] uppercase tracking-wider truncate max-w-[10rem] ${color}`}>
        {clue.cancelled ? 'cancelled' : 'restored'} by {clue.toggledByName}
      </span>
    );
  }
  if (duplicate) return <span className={tone}>duplicate</span>;
  if (clue.cancelled) return <span className={tone}>cancelled</span>;
  return null;
}

function ClueRow({
  clue,
  duplicate,
  saboteur,
  showRole,
  large,
  interactive,
}: {
  clue: ClueView;
  duplicate: boolean;
  saboteur: boolean;
  showRole: boolean;
  large: boolean;
  interactive: boolean;
}) {
  const hasTeam = clue.authorTeam !== undefined && clue.authorTeam !== null;
  const roleTone = !showRole ? '' : saboteur ? 'text-red-400' : 'text-emerald-400';
  const roleDot = saboteur ? 'bg-red-400' : 'bg-emerald-400';
  return (
    <motion.div
      initial={false}
      animate={{ opacity: clue.cancelled ? 0.5 : 1 }}
      transition={CLUE_CANCEL_TRANSITION}
      className={`flex flex-wrap items-center gap-3 glass-card rounded-xl px-3 ${large ? 'clue-row-large py-4' : 'py-3'} border border-white/5 transition-[border-color,transform] ${
        interactive ? 'hover:border-white/20 active:scale-[0.99]' : ''
      }`}
    >
      <span
        className={`min-w-0 font-display tracking-wider break-words ${large ? 'text-2xl' : 'text-lg'} ${
          clue.cancelled ? 'text-gray-500 line-through' : 'text-white'
        }`}
      >
        {clue.text}
      </span>
      <span className="ml-auto flex items-center gap-2 text-xs text-gray-400 shrink-0">
        {saboteur && <span className="text-[10px] uppercase tracking-wider text-red-400">saboteur</span>}
        <ClueMark clue={clue} duplicate={duplicate} />
        {clue.authorName && <span className={`truncate max-w-[8rem] ${roleTone}`}>{clue.authorName}</span>}
        {showRole && <span aria-hidden="true" className={`w-2.5 h-2.5 rounded-full shrink-0 ${roleDot}`} />}
        {hasTeam && <TeamDot team={clue.authorTeam!} />}
      </span>
    </motion.div>
  );
}
