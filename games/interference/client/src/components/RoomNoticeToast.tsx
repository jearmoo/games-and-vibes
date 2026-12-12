import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';
import { useGameStore } from '../store';

const NOTICE_MS = 3500;

/** Brief notice at the top (someone left). Non blocking: taps go through to the screen underneath. */
export default function RoomNoticeToast() {
  const notice = useGameStore((s) => s.notice);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => {
      useGameStore.setState((s) => (s.notice?.id === notice.id ? { notice: null } : {}));
    }, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  return (
    <div className="fixed top-24 inset-x-0 z-40 flex justify-center px-4 pointer-events-none" aria-live="polite">
      <AnimatePresence>
        {notice && (
          <motion.div
            key={notice.id}
            {...fadeInMotion}
            exit={{ opacity: 0 }}
            role="status"
            className="glass-card px-4 py-2 rounded-xl border border-white/10 text-gray-200 text-sm text-center max-w-sm"
          >
            {notice.text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
