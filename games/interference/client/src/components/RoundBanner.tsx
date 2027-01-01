import { AnimatePresence, motion } from 'motion/react';
import { InterferenceMode, InterferencePhase, InterferenceRole } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { teamHex, teamName, useGameStore } from '../store';
import TankTimer from './TankTimer';

/** Phase timer and who is guessing. `title` names the phase, for screens where nothing else does. */
export default function RoundBanner({ game, title }: { game: InterferenceGameView; title?: string }) {
  const guesserIsMe = game.myRole === InterferenceRole.GUESSER;
  const guesserOffline = useGameStore((s) => s.room?.players.find((p) => p.id === game.guesserId)?.connected === false);
  // The guesser has nothing to do while clues are written, so being offline then is fine.
  const guesserMissed = guesserOffline && !guesserIsMe && game.phase !== InterferencePhase.CLUING;
  return (
    <div className="space-y-2">
      {game.timerEnd && game.timerSeconds ? <TankTimer endTime={game.timerEnd} duration={game.timerSeconds} /> : null}
      <div className="round-banner-heading">
        {/* One line on a phone. A long name or team pushes the phase onto a second line. */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <div
            className="min-w-0 text-xl font-light leading-tight text-foam break-words"
            style={game.guesserTeam !== null ? { color: teamHex(game.guesserTeam) } : undefined}
          >
            {guesserIsMe ? 'You are guessing' : `${game.guesserName} is guessing`}
            {game.guesserTeam !== null && <>, {teamName(game.guesserTeam)}</>}
          </div>
          <div className="text-xs text-mist">
            {title}
            {title && game.mode === InterferenceMode.SOLO && ', '}
            {game.mode === InterferenceMode.SOLO && <DestructiveCount count={game.destructiveCount} />}
          </div>
        </div>
        <AnimatePresence>{guesserMissed && <GuesserOfflineNotice game={game} />}</AnimatePresence>
      </div>
    </div>
  );
}

/** SOLO: how many destructive clue givers were dealt (public; nobody but each of them knows who). */
function DestructiveCount({ count }: { count: number }) {
  return <span className="text-coral">{count === 0 ? 'none' : count} destructive</span>;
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
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="overflow-hidden text-coral text-sm"
      aria-live="polite"
    >
      <div className="pt-2">{text}</div>
    </motion.div>
  );
}
