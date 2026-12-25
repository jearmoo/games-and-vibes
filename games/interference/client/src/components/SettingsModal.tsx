import { useEffect } from 'react';
import { motion } from 'motion/react';
import { createPortal } from 'react-dom';
import { fadeInMotion } from '@games/client-core';
import { useRoom } from '../store';
import LobbySettings from './LobbySettings';

/** The host's settings during a game. */
export default function SettingsModal({ onClose }: { onClose: () => void }) {
  const room = useRoom();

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
      aria-label="Settings"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <motion.div
        {...fadeInMotion}
        className="relative max-w-sm w-full max-h-[80vh] overflow-auto space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-surface-card rounded-2xl">
          <LobbySettings settings={room.settings} categories={room.categories} editable midGame />
        </div>
        <button
          onClick={onClose}
          className="w-full min-h-12 py-3 rounded-2xl font-display tracking-wider text-white bg-surface-raised hover:bg-surface-hover border border-white/10 transition-all active:scale-[0.97]"
        >
          Done
        </button>
      </motion.div>
    </div>,
    document.body,
  );
}
