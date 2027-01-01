import { useRef } from 'react';
import { AnimatePresence, motion, useInView } from 'motion/react';
import { ClueState, InterferenceMode } from '@games/interference-shared';
import type { InterferenceGameView, ParticipantStatus } from '@games/interference-shared';
import { useMoreBelow } from '../more-below';
import { teamHex } from '../store';
import { WaveBehind } from '../waves/wave-lines';
import type { WaveLineSpec } from '../waves/wave-lines';
import FadingText from './FadingText';
import TeamDot from './TeamDot';

const ROW_FADE = { duration: 0.35, ease: 'easeOut' } as const;

interface GiverStatus {
  /** Shown next to the name. Empty once the clue is in: then the wave comes in and the name goes light. */
  word: string;
  nameStyle: string;
  wordStyle: string;
}

function giverStatus(p: ParticipantStatus): GiverStatus {
  if (p.clueState === ClueState.SUBMITTED) return { word: '', nameStyle: 'font-light text-foam', wordStyle: '' };
  if (p.clueState === ClueState.SKIPPED) {
    return { word: 'skipped', nameStyle: 'font-light text-haze', wordStyle: 'text-haze' };
  }
  if (!p.connected) return { word: 'offline', nameStyle: 'font-light text-coral', wordStyle: 'text-coral' };
  if (!p.required) {
    return { word: 'thinking, optional', nameStyle: 'font-light text-mist', wordStyle: 'text-mist' };
  }
  return { word: 'thinking', nameStyle: 'font-semibold text-foam', wordStyle: 'text-foam' };
}

/** Name size. Rows are read, never tapped, so they tighten as the room fills and only a very full one scrolls. */
function rowSize(count: number): string {
  if (count <= 4) return 'min-h-[3rem] text-4xl';
  if (count <= 6) return 'min-h-[2.5rem] text-3xl';
  return 'min-h-[2.125rem] text-2xl';
}

export function countLine(participants: ParticipantStatus[]): string {
  const sent = participants.filter((p) => p.clueState === ClueState.SUBMITTED).length;
  const skipped = participants.filter((p) => p.clueState === ClueState.SKIPPED).length;
  const line = `${sent} of ${participants.length} clues in`;
  return skipped > 0 ? `${line}, ${skipped} skipped` : line;
}

/** This round's clue givers and whose clue is in. Never shows clue text, so it is safe for the guesser. */
export default function ClueGivers({
  game,
  showCount = true,
}: {
  game: InterferenceGameView;
  /** Off where the screen already says how many clues are in. */
  showCount?: boolean;
}) {
  const teams = game.mode === InterferenceMode.TEAMS;
  const size = rowSize(game.participants.length);
  const count = countLine(game.participants);
  const { ref, moreBelow } = useMoreBelow<HTMLUListElement>();

  return (
    <section aria-label="Clue progress" className="pinned-list flex min-h-[9rem] flex-1 flex-col">
      {showCount && (
        <div className="text-center text-xs text-mist tabular-nums" aria-live="polite">
          <FadingText id={count}>{count}</FadingText>
        </div>
      )}
      <motion.ul
        ref={ref}
        layoutScroll
        className={`pinned-list flex min-h-0 flex-1 flex-col overflow-y-auto ${moreBelow}`}
      >
        <AnimatePresence initial={false}>
          {game.participants.map((p) => (
            <ClueGiverRow key={p.playerId} participant={p} team={teams ? p.team : null} size={size} />
          ))}
        </AnimatePresence>
      </motion.ul>
    </section>
  );
}

function ClueGiverRow({
  participant,
  team,
  size,
}: {
  participant: ParticipantStatus;
  team: number | null;
  size: string;
}) {
  const row = useRef<HTMLLIElement>(null);
  // The canvas does not know about scrolling lists, so a row scrolled out of sight turns its own wave off.
  const inView = useInView(row, { amount: 0.5 });
  const status = giverStatus(participant);
  const sent = participant.clueState === ClueState.SUBMITTED;
  const offline = participant.clueState === ClueState.PENDING && !participant.connected;
  let tone: WaveLineSpec['tone'] = 'crest';
  if (team !== null) tone = teamHex(team) as `#${string}`;
  if (offline) tone = 'coral';

  return (
    <motion.li
      ref={row}
      layout="position"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={ROW_FADE}
      className={`relative flex max-h-24 flex-1 shrink-0 items-center gap-3 ${size}`}
    >
      <WaveBehind shape={participant.name} tone={tone} on={sent && inView} flat={offline && inView} />
      {team !== null && <TeamDot team={team} />}
      <span className={`relative min-w-0 truncate leading-tight transition-colors duration-300 ${status.nameStyle}`}>
        {participant.name}
      </span>
      {/* Right beside the name, so in a full room nobody has to trace a line across the screen to match them. */}
      <FadingText id={status.word} className={`relative shrink-0 text-sm ${status.wordStyle}`}>
        {/* Behind "offline", the page colour keeps the flat line from striking the word through. */}
        {status.word && <span className={offline ? 'block bg-deep px-2' : ''}>{status.word}</span>}
      </FadingText>
      {sent && <span className="sr-only">clue in</span>}
    </motion.li>
  );
}
