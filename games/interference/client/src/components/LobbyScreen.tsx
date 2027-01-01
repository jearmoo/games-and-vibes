import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ConfirmModal, RoomQrButton, fadeInMotion, roomUrl } from '@games/client-core';
import { InterferenceMode } from '@games/interference-shared';
import type { InterferencePlayerDTO } from '@games/interference-shared';
import { useSound } from '../sound/sound';
import { useMoreBelow } from '../more-below';
import { teamHex, teamName, useGameStore, useIsHost, useMyPlayer, useRoom } from '../store';
import { WaveBehind, type WaveLineSpec } from '../waves/wave-lines';
import { startBlockers } from '../start-rules';
import LobbySettings from './LobbySettings';
import TeamPicker from './TeamPicker';
import HowToPlayModal from './HowToPlayModal';
import PlayerRoster from './PlayerRoster';

const COPIED_NOTICE_MS = 2000;

type Sheet = 'settings' | 'players' | null;

export default function LobbyScreen() {
  const room = useRoom();
  const roomCode = useGameStore((s) => s.roomCode);
  const { startGame, leaveRoom } = useGameStore.getState();
  const host = useIsHost();
  const me = useMyPlayer();
  const sound = useSound();

  const [rulesOpen, setRulesOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);

  const teams = room.settings.mode === InterferenceMode.TEAMS;
  const blockers = startBlockers(room);
  const canStart = blockers.length === 0;

  const shareUrl = roomCode ? roomUrl(roomCode) : '';
  const handleCopy = useCallback(() => {
    if (!shareUrl) return;
    navigator.clipboard?.writeText(shareUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), COPIED_NOTICE_MS);
    });
  }, [shareUrl]);

  // The top and bottom are painted in the page colour, so a wave never runs under them when the players scroll.
  return (
    <motion.div {...fadeInMotion} className="pinned-screen h-full flex flex-col">
      <div className="relative z-10 shrink-0 bg-deep">
        <div className="max-w-xl mx-auto px-5 pt-2 pb-2">
          <div className="flex items-center justify-between gap-4 text-sm">
            <button onClick={sound.toggle} aria-pressed={sound.on} className="tank-link min-h-11">
              <FadingText text={sound.on ? 'Sound on' : 'Sound off'} />
            </button>
            <div className="flex items-center gap-5">
              <button onClick={() => setRulesOpen(true)} className="tank-link min-h-11">
                How to play
              </button>
              <button onClick={() => setConfirmLeave(true)} className="tank-link min-h-11">
                Leave
              </button>
            </div>
          </div>
          <div className="flex items-end justify-between gap-4">
            <div>
              <button
                onClick={handleCopy}
                className="text-5xl font-light leading-none text-foam"
                aria-label={`Room code ${roomCode}, tap to copy link`}
                title="Tap to copy link"
              >
                {roomCode}
              </button>
            </div>
            <div className="flex items-center gap-5 text-sm" aria-live="polite">
              <button onClick={handleCopy} className="tank-link min-h-11 whitespace-nowrap">
                <FadingText text={copied ? 'Link copied' : 'Copy link'} />
              </button>
              <RoomQrButton roomCode={roomCode} shareUrl={shareUrl} className="tank-link min-h-11 whitespace-nowrap" />
            </div>
          </div>
        </div>
      </div>

      <LobbyPlayers
        players={room.players}
        hostId={room.hostId}
        myId={me?.id ?? null}
        teamCount={teams ? room.settings.teamCount : null}
      />

      <div className="relative z-10 shrink-0 bg-deep">
        <div className="max-w-xl mx-auto px-5 pt-2 pb-4 space-y-3">
          {teams && <TeamPicker players={room.players} teamCount={room.settings.teamCount} myTeam={me?.team ?? null} />}

          <div className="flex gap-3">
            <button onClick={() => setSheet('settings')} className="tank-btn min-h-11 flex-1 py-2">
              Settings
            </button>
            <button onClick={() => setSheet('players')} className="tank-btn min-h-11 flex-1 py-2">
              Players
            </button>
          </div>

          {host ? (
            <>
              {!canStart && (
                <div className="flex flex-wrap gap-x-1.5 text-sun text-sm" aria-live="polite">
                  {blockers.map((reason) => (
                    <motion.span key={reason} {...fadeInMotion}>
                      {reason}
                    </motion.span>
                  ))}
                </div>
              )}
              <button onClick={startGame} disabled={!canStart} className="tank-btn tank-btn-solid w-full text-lg">
                Start game
              </button>
            </>
          ) : (
            <div className="py-3 text-center text-mist">Waiting for the host to start.</div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {sheet === 'settings' && (
          <LobbySheet key="settings" label="Settings" onClose={() => setSheet(null)}>
            <LobbySettings settings={room.settings} categories={room.categories} editable={host} />
          </LobbySheet>
        )}
        {sheet === 'players' && (
          <LobbySheet key="players" label="Players" onClose={() => setSheet(null)}>
            <PlayerRoster allowKick />
          </LobbySheet>
        )}
        {rulesOpen && <HowToPlayModal key="rules" mode={room.settings.mode} onClose={() => setRulesOpen(false)} />}
      </AnimatePresence>
      {confirmLeave && (
        <ConfirmModal
          destructive
          title="Leave room?"
          message="You can rejoin with the room code."
          confirmLabel="Leave"
          cancelLabel="Stay"
          onConfirm={leaveRoom}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
    </motion.div>
  );
}

/** Words that change in place: the new ones fade in. */
function FadingText({ text }: { text: string }) {
  return (
    <motion.span key={text} {...fadeInMotion}>
      {text}
    </motion.span>
  );
}

/** Names shrink as the room fills, so about twelve players fit before the list has to scroll. Long names shrink to fit. */
function nameSize({ name, playerCount }: { name: string; playerCount: number }): string {
  if (name.length > 16) return 'text-xl';
  if (playerCount > 7 || name.length > 12) return 'text-2xl';
  if (playerCount > 6 || name.length > 9) return 'text-3xl';
  return 'text-[40px]';
}

/** Everyone in the room, each in front of their own wave. In Teams mode (`teamCount` set) teammates sit together. */
function LobbyPlayers({
  players,
  hostId,
  myId,
  teamCount,
}: {
  players: InterferencePlayerDTO[];
  hostId: string | null;
  myId: string | null;
  teamCount: number | null;
}) {
  const { ref: moreRef, moreBelow } = useMoreBelow<HTMLDivElement>();
  const teamOf = (p: InterferencePlayerDTO) =>
    teamCount !== null && p.team !== null && p.team < teamCount ? p.team : null;
  const rows =
    teamCount === null ? players : [...players].sort((a, b) => (teamOf(a) ?? teamCount) - (teamOf(b) ?? teamCount));

  return (
    <motion.div
      ref={moreRef}
      layoutScroll
      className={`pinned-list flex-1 min-h-0 overflow-y-auto overflow-x-hidden ${moreBelow}`}
    >
      <div className="relative min-h-full max-w-xl mx-auto px-5 py-2 flex flex-col justify-evenly">
        <AnimatePresence initial={false} mode="popLayout">
          {rows.map((player) => {
            const team = teamOf(player);
            const picking = teamCount !== null && team === null;
            const tone = team !== null ? (teamHex(team) as WaveLineSpec['tone']) : picking ? 'haze' : 'crest';
            return (
              <motion.div
                key={player.id}
                layout="position"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.35, ease: 'easeOut' }}
                className="relative flex w-full items-baseline justify-between gap-3 py-0.5"
              >
                <WaveBehind
                  shape={player.name}
                  tone={player.connected ? tone : 'coral'}
                  on={player.connected && !picking}
                  flat={!player.connected}
                />
                <span
                  className={`relative min-w-0 truncate font-light leading-tight transition-colors duration-500 ${nameSize(
                    {
                      name: player.name,
                      playerCount: players.length,
                    },
                  )} ${player.connected ? 'text-foam' : 'text-coral'}`}
                >
                  {player.name}
                </span>
                {/* Page coloured, so the wave breaks around these small words instead of striking them through. */}
                <span className="relative flex shrink-0 items-baseline gap-2 bg-deep px-1 text-sm text-mist empty:hidden">
                  {!player.connected && (
                    <motion.span {...fadeInMotion} className="font-semibold text-coral">
                      offline
                    </motion.span>
                  )}
                  {player.id === hostId && <motion.span {...fadeInMotion}>host</motion.span>}
                  {player.id === myId && <span>(you)</span>}
                  {team !== null && (
                    <motion.span
                      key={team}
                      {...fadeInMotion}
                      className="font-semibold"
                      style={{ color: teamHex(team) }}
                    >
                      {teamName(team)}
                    </motion.span>
                  )}
                  {picking && <motion.span {...fadeInMotion}>no team yet</motion.span>}
                </span>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

/** A sheet over the lobby for the things that used to fill it: settings and the player list. */
function LobbySheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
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
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-plate/90" />
      <div
        className="plate border border-line relative max-w-sm w-full max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <motion.div layoutScroll className="min-h-0 overflow-auto">
          {children}
        </motion.div>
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
