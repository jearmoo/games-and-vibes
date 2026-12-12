import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { ConfirmModal, RoomQrButton } from '@games/client-core';
import {
  buildDeck,
  dealStatus,
  DECK_GROUPS,
  DECK_ITEM_MAP,
  MIN_DEAL_PLAYERS,
  resolveSelection,
  type DeckItem,
  type RoleTeam,
} from '@games/two-rooms-and-a-boom-shared';
import { socket } from '../socket';
import { useGameStore, useIsHost, useSelection } from '../store';
import RolesInPlay from './RolesInPlay';

const TEAM_DOT: Record<RoleTeam, string> = {
  blue: 'bg-boom-blue',
  red: 'bg-boom-red',
  grey: 'bg-boom-grey',
};

export default function LobbyScreen() {
  const room = useGameStore((s) => s.room)!;
  const isHost = useIsHost();
  const selection = useSelection();
  const updateSelection = useGameStore((s) => s.updateSelection);
  const startGame = useGameStore((s) => s.startGame);
  const leaveRoom = useGameStore((s) => s.leaveRoom);
  const playerId = useGameStore((s) => s.playerId);

  const [showCatalog, setShowCatalog] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [kickTarget, setKickTarget] = useState<{ id: string; name: string } | null>(null);
  const shareUrl = `${window.location.origin}/${room.code}`;

  // Everyone seated is dealt a card, online or not, so the counts use the whole roster.
  const playerCount = room.players.length;
  const selected = useMemo(() => new Set(resolveSelection(selection)), [selection]);

  // Live deck preview: chosen cards + auto-balanced filler for this headcount.
  const deck = useMemo(() => buildDeck({ selectedItemIds: [...selected], playerCount }), [selected, playerCount]);
  const status = dealStatus({ deck, playerCount });

  function copyLink(): void {
    navigator.clipboard?.writeText(shareUrl).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => {},
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="h-full flex flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="p-4 sm:p-6 max-w-2xl mx-auto w-full">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 mb-4">
            <button onClick={copyLink} className="text-left">
              <div className="text-[10px] uppercase tracking-[0.3em] text-gray-500 mb-1">Room code · tap to copy</div>
              <div className="font-display text-4xl tracking-[0.3em] text-accent">{room.code}</div>
              <div className="text-accent/80 text-xs mt-1 h-4">{copied ? 'Link copied!' : ''}</div>
            </button>
            <div className="flex items-center gap-2">
              <RoomQrButton roomCode={room.code} shareUrl={shareUrl} className="btn-ghost btn-ghost-sm" />
              <button onClick={() => setConfirmLeave(true)} className="btn-ghost btn-ghost-sm">
                Leave
              </button>
            </div>
          </div>

          {/* Players */}
          <div className="glass-card rounded-2xl p-4 mb-4">
            <h2 className="text-gray-400 text-xs tracking-widest uppercase mb-3">Players ({playerCount})</h2>
            <div className="space-y-1.5">
              {room.players.map((p) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg text-sm ${
                    p.id === playerId ? 'bg-white/5 text-white font-semibold' : 'text-gray-300'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="truncate">{p.name}</span>
                    {p.id === playerId && <span className="text-[10px] opacity-60">(you)</span>}
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    {room.hostId === p.id && (
                      <span className="text-[9px] font-semibold tracking-wide px-1.5 py-0.5 rounded bg-accent/20 text-accent border border-accent/20 leading-none">
                        HOST
                      </span>
                    )}
                    {isHost && p.id !== playerId && (
                      <button
                        onClick={() => setKickTarget({ id: p.id, name: p.name })}
                        className="-my-3 -mr-3 flex h-10 w-11 items-center justify-center text-gray-500 hover:text-boom-red-glow transition-colors text-base leading-none"
                        title={`Kick ${p.name}`}
                      >
                        &times;
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Deck preview */}
          <div className="glass-card rounded-2xl p-4">
            <div className="flex items-center justify-between gap-3 mb-1">
              <h2 className="text-gray-400 text-xs tracking-widest uppercase">Deck for {playerCount} players</h2>
              <span className={`text-sm font-semibold ${status.canDeal ? 'text-green-400' : 'text-boom-red-glow'}`}>
                {status.reason ?? `${deck.cardCount} cards`}
              </span>
            </div>
            <p className="text-[11px] text-gray-500 mb-3">
              President &amp; Bomber are always in. Blue/Red team members
              {deck.gambler > 0 ? ' and a Gambler' : ''} fill the rest automatically.
            </p>
            <RolesInPlay composition={deck.composition} />
            {!deck.valid && playerCount >= MIN_DEAL_PLAYERS && (
              <p className="text-boom-red-glow text-xs mt-2">
                Remove {deck.overBy} selected card{deck.overBy === 1 ? '' : 's'} to fit {playerCount} players.
              </p>
            )}

            {isHost && (
              <div className="flex flex-wrap gap-2 mt-3">
                <button className="btn-ghost btn-ghost-sm" onClick={() => setShowCatalog(true)}>
                  Choose roles
                </button>
                {selected.size > 0 && (
                  <button className="btn-ghost btn-ghost-sm" onClick={() => updateSelection([])}>
                    Clear extras
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Deal bar: pinned under the scrolling list so the host never hunts for it */}
      <div className="shrink-0 border-t border-white/10 bg-surface-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto">
          {isHost ? (
            <div className="flex items-center gap-3">
              <div
                className={`min-w-0 flex-1 text-sm leading-snug ${
                  status.canDeal ? 'text-gray-300' : 'text-boom-red-glow font-semibold'
                }`}
              >
                {status.reason ?? `${playerCount} players, ${deck.cardCount} cards`}
              </div>
              <button
                className="btn-primary shrink-0 px-6 font-display tracking-wider disabled:opacity-30"
                disabled={!status.canDeal}
                onClick={startGame}
              >
                Deal roles
              </button>
            </div>
          ) : (
            <div className="py-3 text-center text-gray-400 text-sm tracking-wider">Waiting for the host to deal…</div>
          )}
        </div>
      </div>

      {isHost && showCatalog && (
        <RoleCatalogSheet
          selected={selected}
          statusLine={status.reason ?? `${deck.cardCount} cards for ${playerCount} players`}
          canDeal={status.canDeal}
          onChange={updateSelection}
          onDone={() => setShowCatalog(false)}
        />
      )}

      {confirmLeave && (
        <ConfirmModal
          destructive
          title="Leave the room?"
          message="You can join again with the room code."
          confirmLabel="Leave"
          onConfirm={() => {
            setConfirmLeave(false);
            leaveRoom();
          }}
          onCancel={() => setConfirmLeave(false)}
        />
      )}

      {kickTarget && (
        <ConfirmModal
          destructive
          title={`Remove ${kickTarget.name}?`}
          message="They leave the room. They can join again with the room code."
          confirmLabel="Remove"
          onConfirm={() => {
            socket.emit('player:kick', { targetId: kickTarget.id });
            setKickTarget(null);
          }}
          onCancel={() => setKickTarget(null)}
        />
      )}
    </motion.div>
  );
}

/** Full screen role picker: one scroll area, full descriptions, selection kept in the room settings. */
function RoleCatalogSheet({
  selected,
  statusLine,
  canDeal,
  onChange,
  onDone,
}: {
  selected: Set<string>;
  statusLine: string;
  canDeal: boolean;
  onChange: (selectedItemIds: string[]) => void;
  onDone: () => void;
}) {
  const [search, setSearch] = useState('');

  /** Toggle an item; selecting/clearing cascades through requirements server-side too. */
  function toggle(item: DeckItem): void {
    const next = new Set(selected);
    if (next.has(item.id)) next.delete(item.id);
    else next.add(item.id);
    onChange(resolveSelection([...next]));
  }

  /** Group → items filtered by search. Locked primaries are always in, so they are not listed. */
  const visibleGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return DECK_GROUPS.map((group) => ({
      ...group,
      items: group.itemIds
        .map((id) => DECK_ITEM_MAP.get(id))
        .filter((it): it is DeckItem => {
          if (!it || it.kind === 'locked') return false;
          if (q && !it.label.toLowerCase().includes(q)) return false;
          return true;
        }),
    })).filter((group) => group.items.length > 0);
  }, [search]);

  return createPortal(
    <div
      className="fixed inset-0 z-40 flex flex-col bg-surface"
      role="dialog"
      aria-modal="true"
      aria-labelledby="role-catalog-title"
    >
      <div className="shrink-0 border-b border-white/10 bg-surface-card px-4 pt-3 pb-3">
        <div className="max-w-2xl mx-auto">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 id="role-catalog-title" className="font-display text-xl tracking-wide text-white">
                Choose roles
              </h2>
              <div className={`text-xs ${canDeal ? 'text-gray-400' : 'text-boom-red-glow font-semibold'}`}>
                {statusLine}
              </div>
            </div>
            <button className="btn-primary shrink-0 px-6" onClick={onDone}>
              Done
            </button>
          </div>
          <input
            className="game-input w-full rounded-xl px-4 py-2 mt-3 text-white placeholder-gray-600 outline-none"
            placeholder="Search roles…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <div className="max-w-2xl mx-auto px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-6">
          {visibleGroups.length === 0 && <p className="text-center text-sm text-gray-500">No roles match.</p>}
          {visibleGroups.map((group) => (
            <section key={group.id}>
              <div className="mb-2">
                <h3 className="font-display text-base tracking-wide text-white">{group.name}</h3>
                <p className="text-xs text-gray-400 leading-snug">{group.blurb}</p>
              </div>
              <ul className="space-y-1.5">
                {group.items.map((item) => {
                  const on = selected.has(item.id);
                  const locked = !!item.requires && !selected.has(item.requires);
                  return (
                    <li key={item.id}>
                      <button
                        disabled={locked && !on}
                        aria-pressed={on}
                        onClick={() => toggle(item)}
                        className={`w-full flex items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                          on ? 'bg-accent/15 ring-1 ring-accent/40' : 'bg-white/[0.03] hover:bg-white/5'
                        } ${locked && !on ? 'opacity-40 cursor-not-allowed' : ''}`}
                      >
                        <span
                          className={`mt-1.5 h-2.5 w-2.5 rounded-full shrink-0 ${
                            item.kind === 'pack'
                              ? 'bg-gradient-to-r from-boom-blue to-boom-red'
                              : TEAM_DOT[item.team ?? 'grey']
                          }`}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-white">
                            {item.label}
                            {item.kind === 'pack' && <span className="text-xs text-gray-400"> · pack</span>}
                            {locked && (
                              <span className="text-xs text-amber-300/90">
                                {' '}
                                · needs {DECK_ITEM_MAP.get(item.requires!)?.label}
                              </span>
                            )}
                          </span>
                          <span className="block text-xs text-gray-400 leading-snug mt-0.5">{item.blurb}</span>
                        </span>
                        <span
                          className={`text-lg leading-none shrink-0 mt-0.5 ${on ? 'text-accent' : 'text-gray-500'}`}
                        >
                          {on ? '✓' : '+'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
