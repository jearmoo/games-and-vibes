import { motion } from 'motion/react';
import type { PlayerScore } from '@games/interference-shared';
import { useGameStore } from '../store';
import { rankOf } from '../solo-rank';
import { WaveBehind } from '../waves/wave-lines';

/**
 * SOLO leaderboard: ranked rows (ties share a place), the viewer marked. At game over, `winnerIds` is set: the rows are
 * large and each winner stands in front of their wave.
 */
export default function SoloStandings({
  standings,
  winnerIds,
  labelled = false,
}: {
  standings: PlayerScore[];
  winnerIds?: string[];
  /** Shows the word "Standings" above the list, for where it sits among other lists. */
  labelled?: boolean;
}) {
  const playerId = useGameStore((s) => s.playerId);
  return (
    <div aria-label="Standings">
      {labelled && <div className="text-mist text-sm mb-1">Standings</div>}
      <ol>
        {standings.map((row) => {
          const winner = winnerIds?.includes(row.playerId) ?? false;
          const mine = row.playerId === playerId;
          return (
            <motion.li
              key={row.playerId}
              layout="position"
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className={`relative flex items-baseline justify-between gap-3 ${
                winnerIds ? 'py-1.5 text-3xl font-light' : 'py-1 text-lg'
              } ${mine ? 'text-foam' : 'text-mist'} ${winner || (mine && !winnerIds) ? 'font-semibold' : ''}`}
            >
              {winner && <WaveBehind shape={row.name} on tone="sun" />}
              <span className="relative flex items-baseline gap-2 min-w-0">
                <span className="text-mist text-sm font-normal w-5 shrink-0 tabular-nums">
                  {rankOf({ standings, playerId: row.playerId })}.
                </span>
                <span className={`truncate ${winner ? 'text-foam' : ''}`}>{row.name}</span>
                {mine && <span className="text-sm font-normal text-mist shrink-0">(you)</span>}
              </span>
              <span className="relative tabular-nums shrink-0 text-foam">{row.score}</span>
            </motion.li>
          );
        })}
      </ol>
    </div>
  );
}
