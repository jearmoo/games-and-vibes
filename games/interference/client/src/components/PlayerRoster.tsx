import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ConfirmModal } from '@games/client-core';
import { InterferenceMode } from '@games/interference-shared';
import { useGameStore, useIsHost, useMyPlayer, useRoom } from '../store';
import TeamDot from './TeamDot';

type PendingAction = { kind: 'kick' | 'host'; id: string; name: string };

/** Players list shared by the lobby, game over and the Players sheet. The host can hand host to a connected player, and kick in the lobby. */
export default function PlayerRoster({ allowKick }: { allowKick: boolean }) {
  const room = useRoom();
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
    <div className="p-4">
      <div className="text-mist text-sm mb-2">Players ({players.length})</div>
      <div className="relative">
        <AnimatePresence initial={false} mode="popLayout">
          {players.map((p) => {
            const other = host && p.id !== room.hostId;
            return (
              <motion.div
                key={p.id}
                layout="position"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.35, ease: 'easeOut' }}
                className={`flex w-full items-center justify-between gap-3 min-h-11 text-lg text-foam ${
                  p.id === me?.id ? 'font-semibold' : ''
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  {teams && p.team !== null && p.team < room.settings.teamCount && <TeamDot team={p.team} />}
                  <span className="truncate">{p.name}</span>
                  {p.id === room.hostId && <span className="shrink-0 text-xs font-normal text-mist">host</span>}
                  {p.id === me?.id && <span className="shrink-0 text-xs font-normal text-mist">(you)</span>}
                  {!p.connected && <span className="shrink-0 text-xs font-semibold text-coral">offline</span>}
                </span>
                <span className="flex items-center gap-4 shrink-0 text-sm font-normal">
                  {other && p.connected && (
                    <button
                      onClick={() => setPending({ kind: 'host', id: p.id, name: p.name })}
                      className="tank-link min-h-11"
                    >
                      Make host
                    </button>
                  )}
                  {other && allowKick && (
                    <button
                      onClick={() => setPending({ kind: 'kick', id: p.id, name: p.name })}
                      className="tank-link min-h-11 min-w-11 text-coral"
                      title={`Kick ${p.name}`}
                      aria-label={`Kick ${p.name}`}
                    >
                      Kick
                    </button>
                  )}
                </span>
              </motion.div>
            );
          })}
        </AnimatePresence>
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
          confirmLabel={pending.kind === 'kick' ? 'Kick' : 'Make host'}
          cancelLabel="Cancel"
          onConfirm={confirmPending}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}
