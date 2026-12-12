import { useIsHost, useClueGiverInfo } from '../store';
import { socket } from '../socket';

/** Host fallback from docs/disconnect-reconnect.md: the host starts the turn when the cluer is gone before Begin. */
export default function HostBeginTurnButton() {
  const isHost = useIsHost();
  const { disconnected, name } = useClueGiverInfo();
  if (!isHost || !disconnected) return null;

  return (
    <button
      data-testid="host-begin-turn-button"
      onClick={() => socket.emit('clue:begin')}
      className="btn-success w-full max-w-xs py-4 rounded-2xl text-white font-display text-lg tracking-wider transition-all active:scale-[0.97]"
    >
      Start turn without {name ?? 'clue-giver'}
    </button>
  );
}
