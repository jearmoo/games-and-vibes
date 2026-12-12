import { useState } from 'react';
import { ConfirmModal, fadeInMotion } from '@games/client-core';
import { useGameStore, useIsHost } from '../store';
import { socket } from '../socket';
import { motion } from 'motion/react';

export default function ScoringScreen() {
  const round = useGameStore((s) => s.round);
  const settings = useGameStore((s) => s.settings);
  const host = useIsHost();
  const [confirmEnd, setConfirmEnd] = useState(false);

  return (
    <motion.div {...fadeInMotion} className="h-full flex flex-col items-center justify-center p-6 gap-6">
      <h2 className="font-display text-2xl text-white tracking-wider">Round {round} Complete</h2>

      <div className="text-gray-500 text-xs tracking-wider uppercase">
        {settings.rounds !== null && round >= settings.rounds ? 'Final round' : `Round ${round + 1} next`}
      </div>

      {/* Anyone may start the next round; only the host may end the game */}
      <div className="w-full max-w-xs space-y-3">
        <button
          onClick={() => socket.emit('game:next-round')}
          className="btn-primary w-full py-4 rounded-2xl text-white font-display text-lg tracking-wider transition-all active:scale-[0.97]"
        >
          Next Round
        </button>
        {host && (
          <button
            onClick={() => setConfirmEnd(true)}
            className="w-full py-3 rounded-2xl text-gray-400 border border-white/10 hover:text-white hover:border-white/20 font-display text-sm tracking-wider transition-all active:scale-[0.97]"
          >
            End Game
          </button>
        )}
      </div>

      {confirmEnd && (
        <ConfirmModal
          destructive
          title="End the game?"
          message="Everyone goes to the final scores. This cannot be undone."
          confirmLabel="End Game"
          cancelLabel="Keep Playing"
          onConfirm={() => {
            setConfirmEnd(false);
            socket.emit('game:end');
          }}
          onCancel={() => setConfirmEnd(false)}
        />
      )}
    </motion.div>
  );
}
