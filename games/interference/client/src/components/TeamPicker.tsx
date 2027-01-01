import { motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';
import type { InterferencePlayerDTO } from '@games/interference-shared';
import { teamHex, teamName, useGameStore } from '../store';

/** One button per team: join it, or leave it when it is yours. Who is on which team shows in the player list. */
export default function TeamPicker({
  players,
  teamCount,
  myTeam,
}: {
  players: InterferencePlayerDTO[];
  teamCount: number;
  myTeam: number | null;
}) {
  const joinTeam = useGameStore((s) => s.joinTeam);
  const teams = Array.from({ length: teamCount }, (_, team) => team);
  const picked = myTeam !== null && myTeam < teamCount;

  return (
    <div className="space-y-2">
      {!picked && (
        <motion.div {...fadeInMotion} className="text-foam text-sm" aria-live="polite">
          Join a team to play.
        </motion.div>
      )}
      <div className="grid grid-cols-2 gap-3">
        {teams.map((team) => {
          const mine = myTeam === team;
          const size = players.filter((p) => p.team === team).length;
          return (
            <button
              key={team}
              onClick={() => joinTeam({ team: mine ? null : team })}
              className={`tank-btn min-h-11 px-2 py-2 text-sm ${mine ? 'tank-btn-on' : ''}`}
            >
              <motion.span key={mine ? 'leave' : 'join'} {...fadeInMotion}>
                {mine ? 'Leave' : 'Join'}
              </motion.span>{' '}
              <span style={{ color: teamHex(team) }}>{teamName(team)}</span>{' '}
              <span className="font-normal text-mist" aria-label={`${size} players`}>
                {size}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
