import type { ReactNode } from 'react';
import { Timer } from '@games/client-core';
import { InterferenceMode, InterferencePhase, InterferenceRole } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { teamHex, teamName, useGameStore } from '../store';

/** Phase timer, what this phase is for, and who is guessing this round. */
export default function RoundBanner({
  game,
  title,
  children,
}: {
  game: InterferenceGameView;
  title: string;
  children?: ReactNode;
}) {
  const guesserIsMe = game.myRole === InterferenceRole.GUESSER;
  const guesserOffline = useGameStore((s) => s.room?.players.find((p) => p.id === game.guesserId)?.connected === false);
  return (
    <div className="space-y-3">
      {game.timerEnd && game.timerSeconds ? <Timer endTime={game.timerEnd} duration={game.timerSeconds} /> : null}
      <div className="round-banner-heading text-center">
        <div className="text-gray-500 text-xs tracking-wider uppercase mb-1">{title}</div>
        <div
          className="font-display text-lg tracking-wider text-white"
          style={game.guesserTeam !== null ? { color: teamHex(game.guesserTeam) } : undefined}
        >
          {guesserIsMe ? 'You are guessing' : `${game.guesserName} is guessing`}
          {game.guesserTeam !== null && <> &middot; {teamName(game.guesserTeam)}</>}
        </div>
        {game.mode === InterferenceMode.SOLO && <SaboteurCountLine game={game} />}
        {guesserOffline && !guesserIsMe && <GuesserOfflineNotice game={game} />}
        {children}
      </div>
    </div>
  );
}

/** SOLO: how many saboteurs were dealt (public; nobody but each saboteur knows who). */
function SaboteurCountLine({ game }: { game: InterferenceGameView }) {
  const text =
    game.saboteurCount === 0
      ? 'No saboteurs this round'
      : `${game.saboteurCount} ${game.saboteurCount === 1 ? 'saboteur' : 'saboteurs'} among the clue givers`;
  return <div className="text-red-300/80 text-xs mt-1">{text}</div>;
}

/** A disconnected guesser keeps their turn, so this stays calm: the round goes on and they can pick it back up. */
function GuesserOfflineNotice({ game }: { game: InterferenceGameView }) {
  const name = game.guesserName;
  let text = `${name} is offline. Keep going, they rejoin this round when they reconnect.`;
  if (game.phase === InterferencePhase.GUESSING) {
    text = game.timerEnd
      ? `Waiting for ${name} to reconnect. If the timer runs out, the round ends with no points.`
      : `Waiting for ${name} to reconnect.`;
  }
  return (
    <div
      className="mt-2 px-4 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs"
      aria-live="polite"
    >
      {text}
    </div>
  );
}
