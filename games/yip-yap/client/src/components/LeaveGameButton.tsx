import { useState } from 'react';
import { ConfirmModal } from '@games/client-core';
import { useGameStore } from '../store';

/** Quiet Leave control with a confirm. A player who leaves is not dealt into later rounds until they rejoin. */
export default function LeaveGameButton({ className = '' }: { className?: string }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <button
        onClick={() => setConfirming(true)}
        className={`shrink-0 min-h-11 text-gray-500 hover:text-white text-xs tracking-wider transition-colors px-3 border border-white/5 rounded-lg ${className}`}
      >
        Leave
      </button>
      {confirming && (
        <ConfirmModal
          destructive
          title="Leave the keep?"
          message="You won't be dealt into later rounds. You can rejoin with the room code."
          confirmLabel="Leave"
          onConfirm={() => useGameStore.getState().leaveRoom()}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}
