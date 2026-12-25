import { useState } from 'react';
import { ConfirmModal, RoomQrButton, roomUrl } from '@games/client-core';
import { InterferenceMode, InterferencePhase } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { teamHex, teamName, useGameStore, useIsHost, useMyPlayer } from '../store';
import PlayersModal from './PlayersModal';
import SettingsModal from './SettingsModal';
import { ordinal, rankOf } from '../solo-rank';

const STRIP_BUTTON =
  'px-2 py-1 rounded-lg text-[10px] tracking-wider uppercase text-gray-400 hover:text-white hover:bg-white/5 transition-colors';

/** Identity strip, round counter, room code with its QR, and scores, pinned above every in game screen. */
export default function GameHeader({ game }: { game: InterferenceGameView }) {
  const me = useMyPlayer();
  const roomCode = useGameStore((s) => s.roomCode);
  const canEditSettings = useIsHost() && game.phase !== InterferencePhase.GAME_OVER;
  const { leaveRoom } = useGameStore.getState();
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [playersOpen, setPlayersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const myTeam = game.mode === InterferenceMode.TEAMS && me?.team != null ? me.team : null;

  return (
    <div className="bg-surface-card border-b border-white/5">
      {/* Identity strip: players (End Game lives in its sheet) and the host's settings on the left, leave on the right */}
      <div className="flex items-center gap-2 px-3 py-2 text-[10px] border-b border-white/[0.03]">
        <div className="flex items-center shrink-0">
          <button onClick={() => setPlayersOpen(true)} className={STRIP_BUTTON}>
            Players
          </button>
          {canEditSettings && (
            <button onClick={() => setSettingsOpen(true)} className={STRIP_BUTTON}>
              Settings
            </button>
          )}
        </div>
        <div className="flex flex-1 min-w-0 items-center justify-center gap-1">
          <span className="font-semibold text-gray-300 truncate">{me?.name}</span>
          {myTeam !== null && (
            <>
              <span className="text-gray-600">&middot;</span>
              <span className="truncate" style={{ color: teamHex(myTeam) }}>
                {teamName(myTeam)}
              </span>
            </>
          )}
        </div>
        <div className="shrink-0">
          <button onClick={() => setConfirmLeave(true)} className={STRIP_BUTTON}>
            Leave
          </button>
        </div>
      </div>

      {/* Score bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-2">
        <div className="text-gray-600 text-[10px] tracking-[0.2em] uppercase font-medium shrink-0">
          R{game.roundNumber}/{game.totalRounds}
        </div>
        {roomCode && (
          <RoomQrButton
            roomCode={roomCode}
            shareUrl={roomUrl(roomCode)}
            buttonLabel={`${roomCode} · QR`}
            className="shrink-0 px-2 py-1 rounded-lg border border-white/10 text-xs font-semibold tracking-wider text-gray-300 hover:text-white hover:bg-white/5 transition-colors"
          />
        )}
        {game.mode === InterferenceMode.SOLO ? (
          <SoloScore game={game} onOpen={() => setPlayersOpen(true)} />
        ) : game.mode !== InterferenceMode.TEAMS ? (
          <span className="text-amber-400 font-display text-sm tracking-wider">Score: {game.scores[0]}</span>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1" aria-label="Scores">
            {game.scores.map((score, team) => (
              <span
                key={team}
                aria-label={`${teamName(team)}: ${score}`}
                className={`flex items-center gap-1.5 px-1.5 rounded-md ${team === game.guesserTeam ? 'bg-white/5' : ''}`}
              >
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: teamHex(team) }} />
                <span className="font-display text-sm tracking-wider" style={{ color: teamHex(team) }}>
                  {score}
                </span>
              </span>
            ))}
          </div>
        )}
      </div>

      {playersOpen && <PlayersModal game={game} onClose={() => setPlayersOpen(false)} />}
      {settingsOpen && canEditSettings && <SettingsModal onClose={() => setSettingsOpen(false)} />}
      {confirmLeave && (
        <ConfirmModal
          destructive
          title="Leave Room?"
          message="If you are guessing right now, this round will not count."
          confirmLabel="Leave"
          cancelLabel="Stay"
          onConfirm={leaveRoom}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
    </div>
  );
}

/** SOLO: the viewer's own points and place. Opens the Players sheet, which holds the full standings. */
function SoloScore({ game, onOpen }: { game: InterferenceGameView; onOpen: () => void }) {
  const playerId = useGameStore((s) => s.playerId);
  const mine = game.standings.find((s) => s.playerId === playerId);
  const rank = playerId ? rankOf({ standings: game.standings, playerId }) : null;
  return (
    <button
      onClick={onOpen}
      className="min-h-11 -my-2 px-2 rounded-lg text-amber-400 font-display text-sm tracking-wider hover:bg-white/5 transition-colors tabular-nums"
      aria-label="Open standings"
    >
      {mine?.score ?? 0} pts
      {rank !== null && (
        <>
          {' '}
          &middot; {ordinal(rank)} of {game.standings.length}
        </>
      )}
    </button>
  );
}
