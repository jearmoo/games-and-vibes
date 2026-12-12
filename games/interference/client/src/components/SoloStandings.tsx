import type { PlayerScore } from '@games/interference-shared';
import { useGameStore } from '../store';
import { rankOf } from '../solo-rank';

/** SOLO leaderboard: ranked rows (ties share a place), winners highlighted, the viewer marked. */
export default function SoloStandings({
  standings,
  winnerIds = [],
}: {
  standings: PlayerScore[];
  winnerIds?: string[];
}) {
  const playerId = useGameStore((s) => s.playerId);
  return (
    <div className="glass-card rounded-2xl border border-white/10 p-4" aria-label="Standings">
      <div className="text-gray-400 text-xs tracking-widest uppercase mb-3">Standings</div>
      <ol className="space-y-1">
        {standings.map((row) => {
          const winner = winnerIds.includes(row.playerId);
          const mine = row.playerId === playerId;
          return (
            <li
              key={row.playerId}
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm border ${
                winner ? 'border-amber-400/40 bg-amber-500/10' : 'border-transparent'
              } ${mine ? 'text-white font-semibold' : 'text-gray-300'}`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="text-gray-500 text-xs w-5 shrink-0 tabular-nums">
                  {rankOf({ standings, playerId: row.playerId })}.
                </span>
                <span className="truncate">{row.name}</span>
                {mine && <span className="text-[10px] opacity-60 shrink-0">(you)</span>}
              </span>
              <span
                className={`font-display text-lg tabular-nums shrink-0 ${winner ? 'text-amber-400' : 'text-white'}`}
              >
                {row.score}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
