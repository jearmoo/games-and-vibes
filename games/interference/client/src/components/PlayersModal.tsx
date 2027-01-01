import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { createPortal } from 'react-dom';
import { ConfirmModal, fadeInMotion } from '@games/client-core';
import { InterferenceMode, InterferencePhase } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { useMoreBelow } from '../more-below';
import { useGameStore, useIsHost } from '../store';
import PlayerRoster from './PlayerRoster';
import SoloStandings from './SoloStandings';

/**
 * In game roster. The host can kick (for example to unstick a round), hand over host, and end the game (not at game
 * over, which has its own Back to lobby). Everyone else reads it.
 */
export default function PlayersModal({ game, onClose }: { game: InterferenceGameView; onClose: () => void }) {
  const host = useIsHost();
  const [confirmEnd, setConfirmEnd] = useState(false);
  const canEnd = host && game.phase !== InterferencePhase.GAME_OVER;
  const { ref, moreBelow } = useMoreBelow<HTMLDivElement>();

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
      aria-label="Players"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-plate/90" />
      <div
        className="plate relative flex max-h-[85dvh] w-full max-w-sm flex-col border border-line"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close players"
          className="tank-link absolute top-1 right-4 z-10 min-h-11 text-sm"
        >
          Close
        </button>
        <motion.div ref={ref} layoutScroll className={`min-h-0 flex-1 overflow-y-auto ${moreBelow}`}>
          {game.mode === InterferenceMode.SOLO && (
            <div className="p-4 pb-2">
              <SoloStandings standings={game.standings} labelled />
            </div>
          )}
          <PlayerRoster allowKick />
        </motion.div>
        {/* Outside the scrolling list, so a full room never pushes it out of the sheet. */}
        {canEnd && (
          <div className="shrink-0 p-4 pt-3">
            <button onClick={() => setConfirmEnd(true)} className="tank-btn w-full border-coral text-coral">
              End game
            </button>
          </div>
        )}
        {confirmEnd && (
          <ConfirmModal
            destructive
            title="End game?"
            message="Everyone returns to the lobby and the scores are cleared."
            confirmLabel="End game"
            onConfirm={() => {
              setConfirmEnd(false);
              onClose();
              useGameStore.getState().resetGame();
            }}
            onCancel={() => setConfirmEnd(false)}
          />
        )}
      </div>
    </motion.div>,
    document.body,
  );
}
