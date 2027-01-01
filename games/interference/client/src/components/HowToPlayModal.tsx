import { useEffect, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';
import { createPortal } from 'react-dom';
import { InterferenceMode, SOLO_POINTS } from '@games/interference-shared';

/** Same order as the mode picker. One mode's rules show at a time, starting with the room's. */
const MODE_ORDER: InterferenceMode[] = [InterferenceMode.TOGETHER, InterferenceMode.TEAMS, InterferenceMode.SOLO];

const MODE_TITLES: Record<InterferenceMode, string> = {
  [InterferenceMode.TOGETHER]: 'Together',
  [InterferenceMode.TEAMS]: 'Teams',
  [InterferenceMode.SOLO]: 'Solo',
};

/** Role words and the points each role earns share one color. */
const CONSTRUCTIVE = 'text-sun font-medium';
const DESTRUCTIVE = 'text-coral font-medium';

const RULE_LIST = 'space-y-1.5 text-foam list-disc pl-5';

const MODE_RULES: Record<InterferenceMode, ReactNode> = {
  [InterferenceMode.TOGETHER]: (
    <ul className={RULE_LIST}>
      <li>Everyone is on one side and must write a clue.</li>
      <li>Clue givers review the clues first: tap any that are too alike to cancel them, then vote to lock in.</li>
      <li>Each correct guess adds a point to the shared score.</li>
      <li>Anyone can change a verdict on the result screen.</li>
    </ul>
  ),
  [InterferenceMode.TEAMS]: (
    <ul className={RULE_LIST}>
      <li>Teams take turns. The guesser's teammates must write a clue, then review them all and lock in.</li>
      <li>Opponents may write one too: match a clue to cancel it, or mislead the guesser.</li>
      <li>
        Right: <span className={CONSTRUCTIVE}>+1</span> to the guessing team. Wrong:{' '}
        <span className={DESTRUCTIVE}>+1</span> to every other team. Out of time: nobody scores.
      </li>
      <li>The host can change a verdict on the result screen.</li>
    </ul>
  ),
  [InterferenceMode.SOLO]: (
    <ul className={RULE_LIST}>
      <li>
        Everyone for themselves. Each round a few clue givers are secretly{' '}
        <span className={DESTRUCTIVE}>destructive</span>. Hold the card to see your role.
      </li>
      <li>Clue givers review together. Everyone sees who cancelled what.</li>
      <li>
        Right: guesser <span className={CONSTRUCTIVE}>+{SOLO_POINTS.correctGuesser}</span>, each{' '}
        <span className={CONSTRUCTIVE}>constructive</span> clue giver{' '}
        <span className={CONSTRUCTIVE}>+{SOLO_POINTS.correctConstructive}</span>. Wrong: each{' '}
        <span className={DESTRUCTIVE}>destructive</span> one{' '}
        <span className={DESTRUCTIVE}>+{SOLO_POINTS.wrongDestructive}</span>.
      </li>
      <li>No clue, no points. Timeout, no points.</li>
      <li>The host can change a verdict on the result screen.</li>
    </ul>
  ),
};

export default function HowToPlayModal({ mode, onClose }: { mode: InterferenceMode; onClose: () => void }) {
  const [shownMode, setShownMode] = useState(mode);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return createPortal(
    <motion.div
      {...fadeInMotion}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="How to Play"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-plate/90" />
      <div
        className="plate relative border border-line max-w-sm w-full max-h-[85vh] overflow-auto px-5 py-4"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close help"
          className="tank-link absolute top-2.5 right-5 min-h-11 text-sm"
        >
          Close
        </button>

        <div className="font-light text-2xl text-foam mb-2 pr-16">How to Play</div>

        <div className="space-y-3 text-sm leading-snug">
          <ol className="space-y-1.5 text-foam list-decimal pl-5">
            <li>One player guesses the secret word. Everyone else sees it and writes a one word clue.</li>
            <li>Matching clues cancel out, and so do plurals (dog and dogs).</li>
            <li>The guesser sees the clues that are left and makes one guess. Plurals and capitals do not matter.</li>
          </ol>

          <div>
            <div className="mb-3 flex gap-2">
              {MODE_ORDER.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={shownMode === m}
                  onClick={() => setShownMode(m)}
                  className={`tank-btn min-h-11 flex-1 px-2 py-2 ${shownMode === m ? 'tank-btn-on' : ''}`}
                >
                  {MODE_TITLES[m]}
                </button>
              ))}
            </div>
            <motion.div key={shownMode} {...fadeInMotion}>
              {MODE_RULES[shownMode]}
            </motion.div>
          </div>

          <p className="text-mist text-xs">Inspired by the party game Just One.</p>
        </div>
      </div>
    </motion.div>,
    document.body,
  );
}
