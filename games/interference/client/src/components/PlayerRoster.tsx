import { useState } from 'react';
import { ConfirmModal } from '@games/client-core';
import { InterferenceMode } from '@games/interference-shared';
import { useGameStore, useIsHost, useMyPlayer } from '../store';
import TeamDot from './TeamDot';

type PendingAction = { kind: 'kick' | 'host'; id: string; name: string };

/** Players card shared by the lobby and game over. The host can hand host to a connected player, and kick in the lobby. */
export default function PlayerRoster({ allowKick }: { allowKick: boolean }) {
  const room = useGameStore((s) => s.room)!;
  const { kickPlayer, transferHost } = useGameStore.getState();
  const host = useIsHost();
  const me = useMyPlayer();
  const [pending, setPending] = useState<PendingAction | null>(null);

  const players = room.players;
  const teams = room.settings.mode === InterferenceMode.TEAMS;

  const confirmPending = () => {
    if (!pending) return;
    if (pending.kind === 'kick') kickPlayer({ targetId: pending.id });
    else transferHost({ targetId: pending.id });
    setPending(null);
  };

  return (
    <div className="glass-card rounded-2xl border border-white/10 p-4">
      <div className="text-gray-400 text-xs tracking-widest uppercase mb-3">Players ({players.length})</div>
      <div className="space-y-1.5">
        {players.map((p) => {
          const other = host && p.id !== room.hostId;
          return (
            <div
              key={p.id}
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm ${
                p.id === me?.id ? 'bg-white/5 text-white font-semibold' : 'text-gray-300'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                {teams && p.team !== null && p.team < room.settings.teamCount && <TeamDot team={p.team} />}
                <span className="truncate">{p.name}</span>
                {p.id === me?.id && <span className="text-[10px] opacity-60">(you)</span>}
              </span>
              <span className="flex items-center gap-2 shrink-0">
                {p.id === room.hostId && (
                  <span className="text-[9px] font-semibold tracking-wide px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/20 leading-none">
                    HOST
                  </span>
                )}
                {other && p.connected && (
                  <button
                    onClick={() => setPending({ kind: 'host', id: p.id, name: p.name })}
                    className="text-[9px] font-semibold tracking-wide px-1.5 py-0.5 rounded border border-white/10 text-gray-400 hover:text-amber-300 hover:border-amber-400/30 transition-colors leading-none"
                  >
                    MAKE HOST
                  </button>
                )}
                {other && allowKick && (
                  <button
                    onClick={() => setPending({ kind: 'kick', id: p.id, name: p.name })}
                    className="text-gray-500 hover:text-red-400 transition-colors text-base leading-none px-1"
                    title={`Kick ${p.name}`}
                    aria-label={`Kick ${p.name}`}
                  >
                    &times;
                  </button>
                )}
              </span>
            </div>
          );
        })}
      </div>

      {pending && (
        <ConfirmModal
          destructive={pending.kind === 'kick'}
          title={pending.kind === 'kick' ? `Kick ${pending.name}?` : `Make ${pending.name} host?`}
          message={
            pending.kind === 'kick'
              ? "They'll be removed from the room."
              : 'They will control settings and starting games. You stay in the room as a player.'
          }
          confirmLabel={pending.kind === 'kick' ? 'Kick' : 'Make Host'}
          cancelLabel="Cancel"
          onConfirm={confirmPending}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}
