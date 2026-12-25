import { useCallback, useState } from 'react';
import { motion } from 'motion/react';
import { ConfirmModal, RoomQrButton, fadeInMotion, roomUrl } from '@games/client-core';
import { InterferenceMode } from '@games/interference-shared';
import { useGameStore, useIsHost, useMyPlayer, useRoom } from '../store';
import { startBlockers } from '../start-rules';
import LobbySettings from './LobbySettings';
import TeamPicker from './TeamPicker';
import HowToPlayModal from './HowToPlayModal';
import PlayerRoster from './PlayerRoster';

const COPIED_NOTICE_MS = 2000;

export default function LobbyScreen() {
  const room = useRoom();
  const roomCode = useGameStore((s) => s.roomCode);
  const { startGame, leaveRoom } = useGameStore.getState();
  const host = useIsHost();
  const me = useMyPlayer();

  const [rulesOpen, setRulesOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [copied, setCopied] = useState(false);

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

  return (
    <motion.div {...fadeInMotion} className="h-full flex flex-col max-w-xl mx-auto w-full">
      <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4">
        {/* Header: room code + help + leave */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-gray-500 text-[10px] tracking-[0.3em] uppercase mb-1">Room code</div>
            <button
              onClick={handleCopy}
              className="font-display text-4xl tracking-[0.3em] text-white hover:opacity-90 transition-opacity"
              style={{ textShadow: '0 0 30px rgba(99, 102, 241, 0.3)' }}
              title="Tap to copy link"
            >
              {roomCode}
            </button>
            <div className="flex items-center gap-3 text-amber-400/80 text-xs mt-1">
              <span>{copied ? 'Link copied!' : 'Tap to copy link'}</span>
              <RoomQrButton
                roomCode={roomCode}
                shareUrl={shareUrl}
                className="py-1 underline underline-offset-2 whitespace-nowrap hover:text-amber-300 transition-colors"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setRulesOpen(true)}
              className="w-7 h-7 flex items-center justify-center rounded-full glass-card border border-white/10 text-xs text-gray-400 hover:text-amber-400 transition-colors font-semibold"
              title="How to Play"
              aria-label="How to Play"
            >
              ?
            </button>
            <button
              onClick={() => setConfirmLeave(true)}
              className="text-gray-500 hover:text-white text-xs tracking-wider transition-colors px-3 py-1.5 border border-white/5 rounded-lg"
            >
              Leave
            </button>
          </div>
        </div>

        <PlayerRoster allowKick />

        {teams && <TeamPicker players={room.players} teamCount={room.settings.teamCount} myTeam={me?.team ?? null} />}

        <LobbySettings settings={room.settings} categories={room.categories} editable={host} />
      </div>

      {/* Start / waiting: pinned under the scrolling lobby, opaque so the list never shows through */}
      <div className="shrink-0 px-5 pt-3 pb-4 space-y-2 bg-surface-card border-t border-white/10">
        {host ? (
          <>
            {!canStart && (
              <div className="text-amber-400/80 text-xs space-y-0.5" aria-live="polite">
                {blockers.map((reason) => (
                  <div key={reason}>{reason}</div>
                ))}
              </div>
            )}
            <button
              onClick={startGame}
              disabled={!canStart}
              className={`w-full py-4 rounded-2xl font-display text-lg tracking-wider transition-all active:scale-[0.97]
                ${canStart ? 'btn-success text-white' : 'bg-surface-raised text-gray-600 border border-white/5'}`}
            >
              Start Game
            </button>
          </>
        ) : (
          <div className="w-full py-2 text-center text-gray-500 text-sm tracking-wider">
            {teams && (me?.team ?? null) === null ? 'Pick a team above to play.' : 'Waiting for host...'}
          </div>
        )}
      </div>

      {rulesOpen && <HowToPlayModal mode={room.settings.mode} onClose={() => setRulesOpen(false)} />}
      {confirmLeave && (
        <ConfirmModal
          destructive
          title="Leave Room?"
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
