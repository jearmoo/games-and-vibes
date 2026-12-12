import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { fadeInMotion } from '../motionPresets.js';

export interface ConfirmModalProps {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button for actions that cannot be undone (kick, leave, end game). Focus starts on Cancel. */
  destructive?: boolean;
  /** Overrides the confirm button style, for a game's own color. */
  confirmClass?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirm step for one tap actions. Closes on backdrop tap and Escape; focus moves in and returns on close. */
export default function ConfirmModal({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  confirmClass,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const messageId = useId();

  // A confirm is always the top layer: it takes Escape in the capture phase so a sheet underneath does not close too
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onCancel();
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [onCancel]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (destructive ? cancelRef : confirmRef).current?.focus();
    return () => previous?.focus();
  }, [destructive]);

  const confirmStyle = confirmClass ?? (destructive ? 'btn-danger' : 'btn-primary');

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={messageId}
      onClick={onCancel}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <motion.div
        {...fadeInMotion}
        className="relative glass-card rounded-2xl border border-white/10 max-w-xs w-full p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          id={titleId}
          className="font-display text-lg text-white tracking-wider mb-2 break-words"
          style={{ textShadow: '0 0 20px rgba(99,102,241,0.3)' }}
        >
          {title}
        </div>
        <p id={messageId} className="text-gray-300 text-sm mb-6 break-words">
          {message}
        </p>
        <div className="flex gap-3">
          <button
            ref={cancelRef}
            data-testid="confirm-modal-cancel"
            onClick={onCancel}
            className="flex-1 min-h-12 py-3 rounded-xl text-white font-display tracking-wider bg-surface-raised hover:bg-surface-hover border border-white/5 transition-all active:scale-[0.97]"
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            data-testid="confirm-modal-confirm"
            onClick={onConfirm}
            className={`flex-1 min-h-12 py-3 rounded-xl text-white font-display tracking-wider transition-all active:scale-[0.97] ${confirmStyle}`}
          >
            {confirmLabel}
          </button>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}
