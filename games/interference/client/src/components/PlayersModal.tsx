import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { createPortal } from 'react-dom';
import { ConfirmModal, fadeInMotion } from '@games/client-core';
import { InterferenceMode, InterferencePhase } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { useGameStore, useIsHost } from '../store';
import PlayerRoster from './PlayerRoster';
import SoloStandings from './SoloStandings';

/**
 * In game roster. The host can kick (for example to unstick a round), hand over host, and end the game (not at game
 * over, which has its own Back to Lobby). Everyone else reads it.
 */
export default function PlayersModal({ game, onClose }: { game: InterferenceGameView; onClose: () => void }) {
  const host = useIsHost();
  const [confirmEnd, setConfirmEnd] = useState(false);
  const canEnd = host && game.phase !== InterferencePhase.GAME_OVER;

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
      aria-label="Players"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <motion.div
        {...fadeInMotion}
        className="relative max-w-sm w-full max-h-[80vh] overflow-auto space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close players"
          className="absolute top-1 right-1 z-10 w-10 h-10 flex items-center justify-center rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors text-base"
        >
          &times;
        </button>
        {game.mode === InterferenceMode.SOLO && (
          <div className="bg-surface-card rounded-2xl">
            <SoloStandings standings={game.standings} />
          </div>
        )}
        <PlayerRoster allowKick />
        {canEnd && (
          <button
            onClick={() => setConfirmEnd(true)}
            className="w-full min-h-12 py-3 rounded-2xl font-display tracking-wider text-red-300 bg-surface-card hover:bg-red-500/10 border border-red-500/30 transition-all active:scale-[0.97]"
          >
            End Game
          </button>
        )}
        {confirmEnd && (
          <ConfirmModal
            destructive
            title="End Game?"
            message="Everyone returns to the lobby and the scores are cleared."
            confirmLabel="End Game"
            onConfirm={() => {
              setConfirmEnd(false);
              onClose();
              useGameStore.getState().resetGame();
            }}
            onCancel={() => setConfirmEnd(false)}
          />
        )}
      </motion.div>
    </div>,
    document.body,
  );
}
