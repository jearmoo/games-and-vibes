import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ConfirmModal, RoomQrButton, fadeInMotion, roomUrl } from '@games/client-core';
import { InterferenceMode, InterferencePhase } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { teamHex, teamName, useGameStore, useIsHost, useMyPlayer } from '../store';
import { useSound } from '../sound/sound';
import PlayersModal from './PlayersModal';
import SettingsModal from './SettingsModal';
import { ordinal, rankOf } from '../solo-rank';

const MENU_LINK = 'tank-link min-h-11 shrink-0 text-sm';

/**
 * Round, scores and the game's links (players, settings, room code, sound, leave), pinned above every in game screen. It is
 * painted in the page colour, so a wave never runs under it when the screen below scrolls.
 */
export default function GameHeader({ game }: { game: InterferenceGameView }) {
  const me = useMyPlayer();
  const sound = useSound();
  const roomCode = useGameStore((s) => s.roomCode);
  const canEditSettings = useIsHost() && game.phase !== InterferencePhase.GAME_OVER;
  const { leaveRoom } = useGameStore.getState();
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [playersOpen, setPlayersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const myTeam = game.mode === InterferenceMode.TEAMS && me?.team != null ? me.team : null;

  return (
    <div className="relative z-10 bg-deep">
      {/* One row at every width. On a phone the links fold into Menu, so the game gets the space. */}
      <div className="flex min-h-11 items-center gap-x-4 px-4 text-sm text-mist">
        <span className="shrink-0 tabular-nums">
          R{game.roundNumber}/{game.totalRounds}
        </span>
        <span className="min-w-0 truncate">
          <span className="hidden text-foam sm:inline">
            {me?.name}
            {myTeam !== null && ', '}
          </span>
          {myTeam !== null && <span style={{ color: teamHex(myTeam) }}>{teamName(myTeam)}</span>}
        </span>
        <div className="ml-auto flex shrink-0 items-center">
          {game.mode === InterferenceMode.SOLO ? (
            <SoloScore game={game} onOpen={() => setPlayersOpen(true)} />
          ) : game.mode !== InterferenceMode.TEAMS ? (
            <span className="text-foam tabular-nums">Score: {game.scores[0]}</span>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1" aria-label="Scores">
              {game.scores.map((score, team) => (
                <span
                  key={team}
                  aria-label={`${teamName(team)}: ${score}${team === game.guesserTeam ? ', guessing' : ''}`}
                  className="flex items-center gap-1.5 px-1"
                >
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: teamHex(team) }} />
                  <span
                    className={`tabular-nums ${team === game.guesserTeam ? 'font-semibold underline decoration-2 underline-offset-4' : ''}`}
                    style={{ color: teamHex(team) }}
                  >
                    {score}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
        <button
          onClick={() => setMenuOpen((open) => !open)}
          aria-expanded={menuOpen}
          aria-controls="game-menu"
          className="tank-link min-h-11 shrink-0 sm:hidden"
        >
          Menu
        </button>

        {menuOpen && <div className="fixed inset-0 sm:hidden" aria-hidden="true" onClick={() => setMenuOpen(false)} />}
        {/* Any choice closes the menu, except the sound toggle, which shows its new state in place. */}
        <div
          id="game-menu"
          onClick={() => setMenuOpen(false)}
          className={`${
            menuOpen ? 'flex' : 'hidden'
          } absolute right-2 top-full min-w-[12rem] flex-col items-start rounded border border-line bg-plate px-4 py-2 sm:static sm:order-first sm:flex sm:min-w-0 sm:flex-row sm:items-center sm:gap-4 sm:border-0 sm:bg-transparent sm:p-0`}
        >
          <button onClick={() => setPlayersOpen(true)} className={MENU_LINK}>
            Players
          </button>
          {canEditSettings && (
            <button onClick={() => setSettingsOpen(true)} className={MENU_LINK}>
              Settings
            </button>
          )}
          {roomCode && (
            <RoomQrButton
              roomCode={roomCode}
              shareUrl={roomUrl(roomCode)}
              buttonLabel={`${roomCode}, QR`}
              className={MENU_LINK}
            />
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              sound.toggle();
            }}
            aria-pressed={sound.on}
            className={MENU_LINK}
          >
            <motion.span key={String(sound.on)} {...fadeInMotion}>
              {sound.on ? 'Sound on' : 'Sound off'}
            </motion.span>
          </button>
          <button onClick={() => setConfirmLeave(true)} className={MENU_LINK}>
            Leave
          </button>
        </div>
      </div>

      <AnimatePresence>
        {playersOpen && <PlayersModal key="players" game={game} onClose={() => setPlayersOpen(false)} />}
        {settingsOpen && canEditSettings && <SettingsModal key="settings" onClose={() => setSettingsOpen(false)} />}
      </AnimatePresence>
      {confirmLeave && (
        <ConfirmModal
          destructive
          title="Leave room?"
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
    <button onClick={onOpen} className="min-h-11 text-foam tabular-nums" aria-label="Open standings">
      {mine?.score ?? 0} pts
      {rank !== null && (
        <>
          , {ordinal(rank)} of {game.standings.length}
        </>
      )}
    </button>
  );
}
