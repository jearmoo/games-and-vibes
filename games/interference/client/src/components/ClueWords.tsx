import { useRef } from 'react';
import { AnimatePresence, motion, useInView } from 'motion/react';
import { collidingClues } from '@games/interference-shared';
import type { ClueView } from '@games/interference-shared';
import { teamHex } from '../store';
import { WaveBehind } from '../waves/wave-lines';
import FadingText from './FadingText';
import TeamDot from './TeamDot';

const FADE_SECONDS = 0.35;
/** On arrival each word starts this long after the one above it. */
const STAGGER_SECONDS = 0.12;

interface RowSize {
  row: string;
  word: string;
}

/** Words shrink as the list grows, so a full room's clues fit on a phone. Rows that can be tapped stay 44px tall. */
function rowSize({ count, tappable }: { count: number; tappable: boolean }): RowSize {
  if (count <= 4) return { row: 'py-1.5', word: 'text-4xl' };
  return { row: tappable ? 'min-h-11 py-0.5' : 'py-0.5', word: count <= 6 ? 'text-3xl' : 'text-2xl' };
}

interface ClueWordsProps {
  clues: ClueView[];
  /** Runs each author's wave behind their clue. Off for the guesser, who never sees waves while guessing. */
  waves?: boolean;
  /** When set, each clue becomes a button that flips its cancelled state. */
  onToggle?: (authorId: string) => void;
  /** Label clues that match another clue in the list (same word or a plural of it). */
  markDuplicates?: boolean;
}

/** The clue words, large, with the author small beside each. They fade in one after another. */
export default function ClueWords({ clues, waves = false, onToggle, markDuplicates = false }: ClueWordsProps) {
  // Same rule the server uses to auto cancel: identical clues and plural pairs.
  const duplicates = markDuplicates ? collidingClues(clues.map((c) => c.text)) : clues.map(() => false);

  return (
    <ul>
      <AnimatePresence>
        {clues.map((clue, index) => (
          <motion.li
            key={clue.authorId ?? `${clue.text}-${index}`}
            layout="position"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: FADE_SECONDS,
              ease: 'easeOut',
              delay: index * STAGGER_SECONDS,
              layout: { duration: FADE_SECONDS, ease: 'easeOut' },
            }}
          >
            <ClueWordRow
              clue={clue}
              duplicate={duplicates[index]}
              size={rowSize({ count: clues.length, tappable: onToggle !== undefined })}
              waves={waves}
              onToggle={onToggle}
            />
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

function ClueWordRow({
  clue,
  duplicate,
  size,
  waves,
  onToggle,
}: {
  clue: ClueView;
  duplicate: boolean;
  size: RowSize;
  waves: boolean;
  onToggle?: (authorId: string) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  // The canvas does not know about scrolling lists, so a row scrolled out of sight turns its own wave off.
  const inView = useInView(row, { amount: 0.5 });
  const team = clue.authorTeam ?? null;
  const mark = clueMark({ clue, duplicate });
  const standingTone = team === null ? 'crest' : (teamHex(team) as `#${string}`);

  const body = (
    <div ref={row} className={`clue-row-large relative flex items-center justify-between gap-3 ${size.row}`}>
      {waves && clue.authorName && (
        <WaveBehind
          shape={clue.authorName}
          tone={clue.cancelled ? 'haze' : standingTone}
          on={!clue.cancelled && inView}
          flat={clue.cancelled && inView}
        />
      )}
      <span
        className={`clue-word relative -top-[1.5px] min-w-0 break-words ${size.word} font-light line-through decoration-1 transition-colors duration-300 ${
          clue.cancelled ? 'text-haze decoration-haze' : 'text-foam decoration-transparent'
        }`}
      >
        {clue.text}
      </span>
      <span className="relative flex max-w-[45%] shrink-0 flex-col items-end text-right text-xs text-mist">
        {clue.authorName && (
          <span className="flex max-w-full items-center gap-2">
            <span className="truncate">{clue.authorName}</span>
            {team !== null && <TeamDot team={team} />}
          </span>
        )}
        <FadingText id={mark} className={`max-w-full ${clue.cancelled ? 'text-haze' : 'text-crest'}`}>
          {mark && <span className="block truncate">{mark}</span>}
        </FadingText>
      </span>
    </div>
  );

  if (!onToggle || clue.authorId === undefined) return body;
  return (
    <button
      type="button"
      onClick={() => onToggle(clue.authorId!)}
      aria-pressed={clue.cancelled}
      aria-label={`${clue.text}, ${clue.cancelled ? 'cancelled, tap to restore' : 'tap to cancel'}`}
      className="block w-full text-left focus-visible:outline-offset-[-3px]"
    >
      {body}
    </button>
  );
}

/** Who changed a clue by hand ("cancelled by Ana", "restored by Ana"), else the automatic duplicate or cancelled mark. */
function clueMark({ clue, duplicate }: { clue: ClueView; duplicate: boolean }): string {
  if (clue.toggledByName !== undefined) return `${clue.cancelled ? 'cancelled' : 'restored'} by ${clue.toggledByName}`;
  if (duplicate) return 'duplicate';
  return clue.cancelled ? 'cancelled' : '';
}
