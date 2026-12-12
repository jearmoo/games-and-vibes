import { teamHex, teamName } from '../store';

export default function TeamDot({ team, size = 10 }: { team: number; size?: number }) {
  return (
    <span
      role="img"
      aria-label={teamName(team)}
      title={teamName(team)}
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, background: teamHex(team) }}
    />
  );
}
