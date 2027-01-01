import { useEffect, useRef, useState } from 'react';
import { InterferenceMode, RoundOutcome, VoidReason } from '@games/interference-shared';
import { AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react';
import { ConfirmModal } from '@games/client-core';
import type { ClueView, InterferenceGameView, RoundResult } from '@games/interference-shared';
import { seatOf } from '../sound/clue-sounds';
import { playLanding, playRevealed } from '../sound/sound';
import { useMoreBelow } from '../more-below';
import { teamHex, teamName, useGameStore } from '../store';
import { SignalWave, WaveBehind, type WaveTone } from '../waves/wave-lines';
import TeamDot from './TeamDot';

const OUTCOME_COPY: Record<RoundOutcome, { title: string; tone: string }> = {
  [RoundOutcome.CORRECT]: { title: 'Got it', tone: 'text-sun' },
  [RoundOutcome.WRONG]: { title: 'Not quite', tone: 'text-coral' },
  [RoundOutcome.TIMEOUT]: { title: "Time's up", tone: 'text-mist' },
  [RoundOutcome.VOID]: { title: 'Round void', tone: 'text-mist' },
};

const VOID_COPY: Record<VoidReason, string> = {
  [VoidReason.GUESSER_REMOVED]: 'The guesser left the room, so this round does not count.',
  [VoidReason.NO_GUESSER]: 'Nobody was available to guess, so this round does not count.',
};

/** A guess that already ends a sentence ("The zookeeper.") gets no second full stop. */
const ENDS_SENTENCE = /[.!?]$/;

/** The gap between one clue appearing and the next. Long enough to hear each note join. */
const REVEAL_GAP_MS = 650;
/** On a miss, the clues working against the word take this share of the signal away between them. */
const SIGNAL_LOST_TO_OPPOSITION = 0.7;
const ROW_MOTION = {
  layout: true,
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0 },
  transition: { duration: 0.45, ease: 'easeOut' },
} as const;

function guessLine({ result, guesserName }: { result: RoundResult; guesserName: string }): string {
  if (result.outcome === RoundOutcome.VOID) return VOID_COPY[result.voidReason!];
  if (result.outcome === RoundOutcome.TIMEOUT) return `Time ran out before ${guesserName} guessed.`;
  const guess = result.guess ?? '';
  return `${guesserName} guessed "${guess}"${ENDS_SENTENCE.test(guess) ? '' : '.'}`;
}

/** Names for everyone in the round, from the snapshot alone (a removed player shows by their clue). */
function namesFor({ game, result }: { game: InterferenceGameView; result: RoundResult }): Map<string, string> {
  const names = new Map<string, string>();
  for (const clue of result.clues) if (clue.authorId && clue.authorName) names.set(clue.authorId, clue.authorName);
  for (const p of game.participants) names.set(p.playerId, p.name);
  names.set(game.guesserId, game.guesserName);
  return names;
}

/** A clue's part in the round: it helped the guesser, it worked against them, or it was cancelled before they saw it. */
type Side = 'with' | 'against' | 'cancelled';
interface RevealRow {
  key: string;
  clue: ClueView;
  side: Side;
}

/**
 * The clues in the order they are revealed: the ones that helped, then the ones that worked against the guesser
 * (destructive clue givers in Solo, the other teams in Teams), then the cancelled ones.
 */
function revealRows({ game, result }: { game: InterferenceGameView; result: RoundResult }): RevealRow[] {
  const sideOf = (clue: ClueView): Side => {
    if (clue.cancelled) return 'cancelled';
    if (clue.authorId !== undefined && result.destructiveIds.includes(clue.authorId)) return 'against';
    const rival =
      game.mode === InterferenceMode.TEAMS && clue.authorTeam != null && clue.authorTeam !== game.guesserTeam;
    return rival ? 'against' : 'with';
  };
  const rows = result.clues.map((clue, index) => ({
    key: clue.authorId ?? `${clue.text}-${index}`,
    clue,
    side: sideOf(clue),
  }));
  const order: Side[] = ['with', 'against', 'cancelled'];
  return order.flatMap((side) => rows.filter((row) => row.side === side));
}

/**
 * Everything about a finished round. With `cascade` the clues come in one at a time, each with its author's note, and
 * the signal behind them grows or shrinks as they land: the word and the signal stay put, and the clue list under them
 * scrolls to keep the newest clue, then the points, in view. Without it (the last round, looked up from the final
 * scores) everything is simply there, in the flow of the page.
 */
export default function RoundSummary({
  game,
  result,
  cascade = false,
}: {
  game: InterferenceGameView;
  result: RoundResult;
  cascade?: boolean;
}) {
  const room = useGameStore((s) => s.room);
  const playerId = useGameStore((s) => s.playerId);
  const copy = OUTCOME_COPY[result.outcome];
  const solo = game.mode === InterferenceMode.SOLO;
  const right = result.outcome === RoundOutcome.CORRECT;
  const counts = result.outcome !== RoundOutcome.VOID;

  const rows = revealRows({ game, result });
  const helpers = rows.filter((row) => row.side === 'with').length;
  const opposers = rows.filter((row) => row.side === 'against').length;
  // One step per clue, then one more that brings in the points.
  const steps = rows.length + 1;
  const [shown, setShown] = useState(cascade ? 0 : steps);
  const { ref: list, moreBelow } = useMoreBelow<HTMLDivElement>();
  const listEnd = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();

  // A long list follows the cascade: each new clue, and the points after the last one, scroll into view.
  useEffect(() => {
    if (!cascade || shown === 0) return;
    listEnd.current?.scrollIntoView({ block: 'end', behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [shown]);

  useEffect(() => {
    if (shown >= steps) return;
    const timer = setTimeout(
      () => {
        const row = rows[shown];
        const remaining = ((steps - shown) * REVEAL_GAP_MS) / 1000 + 1.4;
        const seat = row?.clue.authorId && room ? seatOf({ room, playerId: row.clue.authorId }) : null;
        if (counts && seat !== null && row.side === 'with') playRevealed({ seat, seconds: remaining, against: false });
        if (counts && seat !== null && row.side === 'against' && !right)
          playRevealed({ seat, seconds: remaining, against: true });
        // Every helping clue is in: a right guess lands on its low note.
        if (right && shown === helpers) playLanding();
        setShown(shown + 1);
      },
      shown === 0 ? 400 : REVEAL_GAP_MS,
    );
    return () => clearTimeout(timer);
    // The cascade runs once, off the result as it first arrived. A changed verdict only moves what is on screen.
  }, [shown, steps]);

  /** What a clue adds to the signal. See WaveLineSpec.signal. */
  const signalOf = (side: Side): number | undefined => {
    if (!counts || side === 'cancelled') return undefined;
    if (side === 'with') return right || opposers > 0 ? 1 : 0;
    return right ? undefined : (-SIGNAL_LOST_TO_OPPOSITION * helpers) / opposers;
  };
  const opposed = rows.slice(0, shown).some((row) => row.side === 'against');
  const signalTone: WaveTone = right ? 'sun' : opposed || opposers === 0 ? 'coral' : 'sun';
  const done = shown >= steps;
  const size = revealSize(rows.length);

  return (
    <div className={cascade ? 'flex h-full min-h-0 flex-col gap-2' : 'space-y-3'}>
      <motion.div {...ROW_MOTION} className="shrink-0 text-center">
        <div className="text-4xl font-light text-foam break-words">{result.word}</div>
        <div className="flex flex-wrap items-baseline justify-center gap-x-2">
          <span className={`text-xl font-light ${copy.tone}`}>{copy.title}</span>
          <span className="min-w-0 break-words text-sm text-mist">
            {guessLine({ result, guesserName: game.guesserName })}
            {result.regradedByName !== null && <> Changed by {result.regradedByName}.</>}
          </span>
        </div>
      </motion.div>

      {counts && helpers > 0 && (
        <SignalWave word={result.word} helpers={helpers} tone={signalTone} className={`shrink-0 ${size.signal}`} />
      )}

      <motion.div
        ref={list}
        layoutScroll
        className={cascade ? `pinned-list min-h-0 flex-1 space-y-1 overflow-y-auto ${moreBelow}` : 'space-y-3'}
      >
        {rows.length > 0 && (
          <ul aria-label="All clues">
            <AnimatePresence initial={cascade}>
              {rows.slice(0, shown).map((row) => (
                <ClueRevealRow
                  key={row.key}
                  row={row}
                  size={size}
                  signal={signalOf(row.side)}
                  showRole={solo || game.mode === InterferenceMode.TEAMS}
                  mine={row.clue.authorId === playerId}
                />
              ))}
            </AnimatePresence>
          </ul>
        )}

        <AnimatePresence>
          {done && (
            <motion.div key="points" {...ROW_MOTION} className="flex flex-wrap items-center justify-center gap-x-6">
              {solo ? (
                <SoloDeltas game={game} result={result} />
              ) : (
                <ScoreDeltas game={game} deltas={result.scoreDeltas} />
              )}
              {solo && <UnseenDestructive game={game} result={result} />}
              {game.canRegrade && <RegradeButton result={result} />}
            </motion.div>
          )}
        </AnimatePresence>
        <div ref={listEnd} aria-hidden="true" />
      </motion.div>
    </div>
  );
}

interface RevealSize {
  row: string;
  word: string;
  signal: string;
}

/** The more clues there are, the smaller each row and the signal above them, so the points stay on screen. */
function revealSize(count: number): RevealSize {
  if (count <= 4) return { row: 'py-1.5', word: 'text-4xl', signal: 'h-24' };
  if (count <= 6) return { row: 'py-0.5', word: 'text-3xl', signal: 'h-16' };
  return { row: 'py-0.5', word: 'text-2xl', signal: 'h-14' };
}

const SIDE_TONE: Record<Side, { text: string; wave: WaveTone; spoken: string }> = {
  with: { text: 'text-sun', wave: 'sun', spoken: 'constructive' },
  against: { text: 'text-coral', wave: 'coral', spoken: 'destructive' },
  cancelled: { text: 'text-haze', wave: 'haze', spoken: 'cancelled' },
};

/**
 * One clue at the result: the word large, its author small. Colour and wave carry the role (yellow and moving with
 * the word, coral and moving against it, grey and flat when cancelled), with the same said in words for screen readers.
 */
function ClueRevealRow({
  row,
  size,
  signal,
  showRole,
  mine,
}: {
  row: RevealRow;
  size: RevealSize;
  signal: number | undefined;
  showRole: boolean;
  mine: boolean;
}) {
  const item = useRef<HTMLLIElement>(null);
  // The canvas does not know about scrolling lists, so a row scrolled out of sight stops drawing its own wave.
  const inView = useInView(item, { amount: 0.5 });
  const { clue, side } = row;
  const cancelled = side === 'cancelled';
  // All together has no roles: every standing clue is simply a clue.
  const tone = cancelled || showRole ? SIDE_TONE[side] : { ...SIDE_TONE.with, spoken: '' };
  return (
    <motion.li ref={item} {...ROW_MOTION} className={`relative flex items-baseline gap-3 ${size.row}`}>
      <WaveBehind
        shape={clue.authorName ?? clue.text}
        tone={tone.wave}
        on={!cancelled}
        flat={cancelled}
        signal={signal}
        unseen={!inView}
      />
      <span
        className={`relative min-w-0 break-words ${size.word} font-light ${tone.text} ${cancelled ? 'line-through' : ''}`}
      >
        {clue.text}
      </span>
      {tone.spoken !== '' && <span className="sr-only">{tone.spoken}</span>}
      <span className="relative ml-auto flex shrink-0 items-center gap-2 text-sm text-mist">
        {clue.toggledByName !== undefined && (
          <span className="max-w-[9rem] truncate text-xs">
            {clue.cancelled ? 'cancelled' : 'restored'} by {clue.toggledByName}
          </span>
        )}
        {clue.authorName && (
          <span className={`max-w-[8rem] truncate ${mine ? 'font-semibold text-foam' : ''}`}>
            {mine ? 'You' : clue.authorName}
          </span>
        )}
        {clue.authorTeam != null && <TeamDot team={clue.authorTeam} />}
      </span>
    </motion.li>
  );
}

/** Flips the automatic verdict for tables that count word forms differently. The server re scores the round. */
function RegradeButton({ result }: { result: RoundResult }) {
  const regrade = useGameStore((s) => s.regrade);
  const [confirming, setConfirming] = useState(false);
  const correct = result.outcome === RoundOutcome.WRONG;
  const target = correct ? 'correct' : 'wrong';
  return (
    <>
      <button type="button" onClick={() => setConfirming(true)} className="tank-link min-h-[44px] text-sm">
        Change to {target}
      </button>
      {confirming && (
        <ConfirmModal
          title={`Change to ${target}?`}
          message="Points for this round will be corrected for everyone."
          confirmLabel={`Change to ${target}`}
          onConfirm={() => {
            setConfirming(false);
            regrade({ correct });
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}

function ScoreDeltas({ game, deltas }: { game: InterferenceGameView; deltas: number[] }) {
  if (game.mode !== InterferenceMode.TEAMS) {
    return deltas[0] > 0 ? (
      <div className="text-3xl font-light text-sun">+1</div>
    ) : (
      <div className="text-mist text-sm">No point this round</div>
    );
  }
  const scored = deltas.map((delta, team) => ({ delta, team })).filter(({ delta }) => delta > 0);
  if (scored.length === 0) return <div className="text-mist text-sm">No points this round</div>;
  return (
    <div className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-lg" aria-label="Points this round">
      {scored.map(({ delta, team }) => (
        <span key={team} style={{ color: teamHex(team) }}>
          {teamName(team)} <span className="tabular-nums">+{delta}</span>
        </span>
      ))}
    </div>
  );
}

/** Every nonzero point this round. Players who earned the same number share one entry, the viewer first. */
function SoloDeltas({ game, result }: { game: InterferenceGameView; result: RoundResult }) {
  const playerId = useGameStore((s) => s.playerId);
  const names = namesFor({ game, result });
  const scored = Object.entries(result.playerDeltas)
    .filter(([, delta]) => delta > 0)
    .sort(([a], [b]) => (a === playerId ? -1 : b === playerId ? 1 : 0));
  if (scored.length === 0) return <div className="text-mist text-sm">No points this round</div>;
  const amounts = [...new Set(scored.map(([, delta]) => delta))];
  return (
    <div className="flex flex-wrap justify-center gap-x-5 text-base text-foam" aria-label="Points this round">
      {amounts.map((amount) => (
        <span key={amount}>
          {scored
            .filter(([, delta]) => delta === amount)
            .map(([id], i) => (
              <span key={id}>
                {i > 0 && ', '}
                <span className={id === playerId ? 'font-semibold' : ''}>
                  {id === playerId ? 'You' : names.get(id)}
                </span>
              </span>
            ))}{' '}
          <span className="tabular-nums text-sun">+{amount}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * Solo: the clue rows show who was destructive by colour. This line covers what the rows cannot: a destructive clue
 * giver who sent no clue, and a round that had none at all.
 */
function UnseenDestructive({ game, result }: { game: InterferenceGameView; result: RoundResult }) {
  const playerId = useGameStore((s) => s.playerId);
  if (result.destructiveIds.length === 0)
    return <div className="text-mist text-sm">No destructive clue givers this round</div>;
  const names = namesFor({ game, result });
  const withClue = new Set(result.clues.map((clue) => clue.authorId));
  const unseen = result.destructiveIds.filter((id) => !withClue.has(id));
  if (unseen.length === 0) return null;
  const who = unseen.map((id) => (id === playerId ? 'You' : (names.get(id) ?? 'A player who left'))).join(', ');
  return (
    <div className="text-sm text-coral" aria-label="Destructive clue givers with no clue">
      Destructive, no clue: {who}
    </div>
  );
}
