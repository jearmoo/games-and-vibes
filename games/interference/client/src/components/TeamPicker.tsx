import type { InterferencePlayerDTO } from '@games/interference-shared';
import { teamHex, teamName, useGameStore } from '../store';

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
  const unassigned = players.filter((p) => p.team === null || p.team >= teamCount);
  const teams = Array.from({ length: teamCount }, (_, team) => team);

  return (
    <div className="glass-card rounded-2xl border border-white/10 p-4">
      <div className="text-gray-400 text-xs tracking-widest uppercase mb-3">Teams</div>
      {myTeam === null && (
        <div
          className="mb-3 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs"
          aria-live="polite"
        >
          You are not on a team yet. Tap Join on a team to play.
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {teams.map((team) => {
          const members = players.filter((p) => p.team === team);
          const mine = myTeam === team;
          return (
            <div
              key={team}
              className="flex flex-col rounded-xl border bg-surface-raised/40 overflow-hidden"
              style={{ borderColor: `${teamHex(team)}${mine ? '99' : '33'}` }}
            >
              <div className="flex items-center justify-between px-3 py-2">
                <span className="font-display text-sm tracking-wider" style={{ color: teamHex(team) }}>
                  {teamName(team)}
                </span>
                <span className="text-gray-500 text-xs">{members.length}</span>
              </div>
              <div className="flex-1 px-3 pb-2 space-y-0.5 text-sm">
                {members.map((p) => (
                  <div key={p.id} className={`truncate ${p.connected ? 'text-gray-300' : 'text-gray-600'}`}>
                    {p.name}
                  </div>
                ))}
                {members.length === 0 && <div className="text-gray-500 text-[11px]">No players yet</div>}
              </div>
              <div className="p-2 pt-0">
                {mine ? (
                  <button
                    onClick={() => joinTeam({ team: null })}
                    className="w-full py-2 rounded-xl text-sm font-medium text-gray-400 border border-white/10 hover:text-white hover:border-white/20 transition-all"
                  >
                    Leave
                  </button>
                ) : (
                  <button
                    onClick={() => joinTeam({ team })}
                    className="w-full py-2 rounded-xl text-sm font-medium text-white border transition-all active:scale-[0.97]"
                    style={{ background: `${teamHex(team)}26`, borderColor: `${teamHex(team)}4d` }}
                  >
                    Join
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {unassigned.length > 0 && (
        <div className="text-xs mt-3">
          <span className="text-amber-400/80 font-medium">Unassigned: </span>
          <span className="text-gray-300">{unassigned.map((p) => p.name).join(', ')}</span>
        </div>
      )}
    </div>
  );
}
