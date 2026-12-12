import { ClueState, InterferenceMode } from '@games/interference-shared';
import type { InterferenceGameView, ParticipantStatus } from '@games/interference-shared';
import TeamDot from './TeamDot';

function stateLabel(p: ParticipantStatus): { text: string; tone: string } {
  if (p.clueState === ClueState.SUBMITTED) return { text: 'clue in', tone: 'text-emerald-400' };
  if (p.clueState === ClueState.SKIPPED) return { text: 'skipped', tone: 'text-gray-500' };
  if (!p.connected) return { text: 'offline', tone: 'text-red-400' };
  return { text: p.required ? 'waiting' : 'clue or skip', tone: 'text-amber-400' };
}

/** Who has handed in a clue. Never shows clue text, so it is safe for the guesser. */
export default function ClueProgress({ game }: { game: InterferenceGameView }) {
  const teams = game.mode === InterferenceMode.TEAMS;
  const done = game.participants.filter((p) => p.clueState !== ClueState.PENDING).length;

  return (
    <div className="glass-card rounded-2xl border border-white/10 p-4" aria-label="Clue progress">
      <div className="flex items-baseline justify-between mb-3">
        <div className="text-gray-400 text-xs tracking-widest uppercase">Clues handed in</div>
        <div className="font-display text-sm tracking-wider text-white tabular-nums">
          {done}/{game.participants.length}
        </div>
      </div>
      <div className="space-y-1">
        {game.participants.map((p) => {
          const label = stateLabel(p);
          return (
            <div key={p.playerId} className="flex items-center justify-between px-3 py-1.5 rounded-lg text-sm">
              <span className="flex items-center gap-2 min-w-0">
                {teams && p.team !== null && <TeamDot team={p.team} size={8} />}
                <span className="truncate text-gray-300">{p.name}</span>
              </span>
              <span className={`text-[10px] uppercase tracking-wider shrink-0 ${label.tone}`}>{label.text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
