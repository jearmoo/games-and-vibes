import { useEffect, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';
import { createPortal } from 'react-dom';
import { InterferenceMode, SOLO_POINTS } from '@games/interference-shared';

const HEADING = 'text-amber-400 font-semibold text-xs uppercase tracking-wider mb-1';

/** Same order as the mode picker. The selected mode's section comes first. */
const MODE_ORDER: InterferenceMode[] = [InterferenceMode.TOGETHER, InterferenceMode.TEAMS, InterferenceMode.SOLO];

const MODE_TITLES: Record<InterferenceMode, string> = {
  [InterferenceMode.TOGETHER]: 'Together Mode',
  [InterferenceMode.TEAMS]: 'Teams Mode',
  [InterferenceMode.SOLO]: 'Solo Mode',
};

const PLUS = 'text-emerald-400 font-medium';

const MODE_RULES: Record<InterferenceMode, ReactNode> = {
  [InterferenceMode.TOGETHER]: (
    <ul className="space-y-1.5 text-gray-300 list-disc pl-5">
      <li>Everyone is on one side. Every clue giver must write a clue.</li>
      <li>
        Before the guesser sees anything, the clue givers review the clues together. Tap any clue to cancel or restore
        it, for other near matches like the same root, then vote to lock them in.
      </li>
      <li>Each correct guess adds a point to the shared score, and the final score earns the group a rating.</li>
    </ul>
  ),
  [InterferenceMode.TEAMS]: (
    <ul className="space-y-1.5 text-gray-300 list-disc pl-5">
      <li>Teams take turns guessing. The guesser's teammates must each write a clue.</li>
      <li>
        Players on other teams may write a clue too, or skip. An opponent's clue is a real clue: if it matches a
        teammate's clue, both cancel. It can also be a decoy that points the guesser the wrong way.
      </li>
      <li>
        In review, only the guesser's teammates can cancel or restore clues, and they vote to lock them in, so opponents
        cannot rush them. If nobody from that team is still connected, the other clue givers vote.
      </li>
      <li>
        <span className={PLUS}>+1</span> to the guessing team for a correct guess.{' '}
        <span className="text-red-400 font-medium">+1</span> to every other team for a wrong guess. If the guess timer
        runs out, nobody scores.
      </li>
    </ul>
  ),
  [InterferenceMode.SOLO]: (
    <>
      <p className="text-gray-300 mb-1.5">
        Every player for themselves, and everyone guesses the same number of times. The clue givers review the clues
        together as in Together mode, and every manual cancel or restore shows who made it. A few clue givers are secret
        saboteurs each round. Everyone knows how many, nobody knows who until the reveal. Press and hold the card to see
        the word and your role: green for honest, red for saboteur.
      </p>
      <ul className="space-y-1 text-gray-300 list-disc pl-5">
        <li>
          Correct guess: guesser <span className={PLUS}>+{SOLO_POINTS.correctGuesser}</span>, every honest clue giver{' '}
          <span className={PLUS}>+{SOLO_POINTS.correctHonest}</span>.
        </li>
        <li>
          Wrong guess: every saboteur <span className="text-red-400 font-medium">+{SOLO_POINTS.wrongSaboteur}</span>.
        </li>
        <li>The guess timer runs out: nobody scores.</li>
        <li>No clue, no points. Saboteurs are revealed after every round.</li>
      </ul>
    </>
  ),
};

export default function HowToPlayModal({ mode, onClose }: { mode: InterferenceMode; onClose: () => void }) {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="How to Play"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <motion.div
        {...fadeInMotion}
        className="relative glass-card rounded-2xl border border-white/10 max-w-sm w-full max-h-[80vh] overflow-auto p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close help"
          className="absolute top-3 right-3 w-10 h-10 flex items-center justify-center rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors text-base"
        >
          &times;
        </button>

        <div
          className="font-display text-lg text-white tracking-wider mb-4"
          style={{ textShadow: '0 0 20px rgba(99, 102, 241, 0.3)' }}
        >
          How to Play
        </div>

        <div className="space-y-4 text-sm leading-relaxed">
          <div>
            <div className={HEADING}>The Game</div>
            <ol className="space-y-1.5 text-gray-300 list-decimal pl-5">
              <li>One player is the guesser and does not see the secret word. Everyone else does.</li>
              <li>Each clue giver writes one single word clue. No phrases, and not the word itself.</li>
              <li>Identical clues and plurals (dog and dogs) cancel each other out automatically.</li>
              <li>
                The guesser sees only the surviving clues, sorted A to Z, and makes one guess. Plurals, capitals,
                punctuation and a leading "a" or "the" do not matter. Then the next player takes a turn guessing.
              </li>
              <li>
                Tables differ on which word forms count, so the verdict can be changed on the result screen: by anyone
                in Together mode, by the host in Teams and Solo.
              </li>
            </ol>
          </div>

          {[mode, ...MODE_ORDER.filter((m) => m !== mode)].map((m) => (
            <div key={m}>
              <div className={HEADING}>{MODE_TITLES[m]}</div>
              {MODE_RULES[m]}
            </div>
          ))}

          <p className="text-gray-500 text-xs text-center pt-1">Inspired by the party game Just One.</p>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}
