import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { ConfirmModal, fadeInMotion } from '@games/client-core';
import { YipYapPhase } from '@games/yip-yap-shared';
import { socket } from '../socket';
import { useGameStore, useIsHost, useOnline, usePhase } from '../store';

/** Host only: opens the list of everyone in the room, where the host can kick between and during rounds. */
export default function PlayersButton({ className }: { className: string }) {
  const host = useIsHost();
  const [open, setOpen] = useState(false);
  if (!host) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        Players
      </button>
      {open && <PlayersSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function PlayersSheet({ onClose }: { onClose: () => void }) {
  const players = useGameStore((s) => s.room?.players ?? []);
  const myId = useGameStore((s) => s.playerId);
  const phase = usePhase();
  const online = useOnline();
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);
  // Looked up live, so the confirm closes if that player leaves first
  const kickTarget = players.find((p) => p.id === confirmKickId);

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
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Players"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/80" />
      <div
        className="relative flex max-h-[85dvh] w-full max-w-sm flex-col rounded-2xl border border-white/10 bg-surface-raised"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 pl-4 pr-2 pt-2">
          <div className="font-display text-lg tracking-wider text-white">Players ({players.length})</div>
          <button type="button" onClick={onClose} className="min-h-11 px-3 text-sm text-gray-300 hover:text-white">
            Close
          </button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
          {players.map((p) => (
            <li key={p.id} className="flex min-h-12 items-center gap-2 text-white">
              <span className="truncate">{p.name}</span>
              {p.id === myId && <span className="shrink-0 text-xs text-gray-400">you</span>}
              {!p.connected && <span className="shrink-0 text-xs text-gray-400">offline</span>}
              {p.id !== myId && (
                <button
                  type="button"
                  disabled={!online}
                  onClick={() => setConfirmKickId(p.id)}
                  aria-label={`Kick ${p.name}`}
                  className="-mr-2 ml-auto min-h-11 min-w-11 shrink-0 px-2 text-sm text-red-300 hover:text-red-200 disabled:opacity-40"
                >
                  Kick
                </button>
              )}
            </li>
          ))}
        </ul>
        {kickTarget && (
          <ConfirmModal
            destructive
            title={`Kick ${kickTarget.name}?`}
            message={
              phase === YipYapPhase.ROUND
                ? 'The round goes on without them. They cannot rejoin until the room is back in the lobby.'
                : "They'll be removed from the keep."
            }
            confirmLabel="Kick"
            onConfirm={() => {
              socket.emit('player:kick', { targetId: kickTarget.id });
              setConfirmKickId(null);
            }}
            onCancel={() => setConfirmKickId(null)}
          />
        )}
      </div>
    </motion.div>,
    document.body,
  );
}
