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
    <motion.div
      {...fadeInMotion}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-plate/90" />
      <div
        className="plate relative max-w-sm w-full max-h-[85vh] flex flex-col border border-line"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-h-0 overflow-auto">
          <LobbySettings settings={room.settings} categories={room.categories} editable midGame />
        </div>
        <div className="shrink-0 p-4">
          <button onClick={onClose} className="tank-btn tank-btn-solid w-full">
            Done
          </button>
        </div>
      </div>
    </motion.div>,
    document.body,
  );
}
