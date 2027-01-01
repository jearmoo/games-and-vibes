import { useEffect, useRef } from 'react';
import { ClueState, InterferencePhase } from '@games/interference-shared';
import type { InterferenceGameView, InterferenceRoomDTO } from '@games/interference-shared';
import { playClueIn } from './sound';

/** A player's seat is their place in the room's player list. It picks their note. */
export function seatOf({ room, playerId }: { room: InterferenceRoomDTO; playerId: string }): number {
  return Math.max(
    0,
    room.players.findIndex((p) => p.id === playerId),
  );
}

/** Plays a player's note when their clue comes in. Nothing on the first snapshot of a round, or outside clue writing. */
export function useClueSounds({ game, room }: { game: InterferenceGameView | null; room: InterferenceRoomDTO | null }) {
  const heard = useRef<{ round: number; ids: Set<string> } | null>(null);
  useEffect(() => {
    if (!game || !room || game.phase !== InterferencePhase.CLUING) {
      heard.current = null;
      return;
    }
    const submitted = game.participants.filter((p) => p.clueState === ClueState.SUBMITTED).map((p) => p.playerId);
    const before = heard.current?.round === game.roundNumber ? heard.current.ids : null;
    heard.current = { round: game.roundNumber, ids: new Set(submitted) };
    if (!before) return;
    for (const playerId of submitted) {
      if (before.has(playerId)) continue;
      playClueIn({
        seat: seatOf({ room, playerId }),
        earlierSeats: [...before].map((id) => seatOf({ room, playerId: id })),
      });
      before.add(playerId);
    }
  }, [game, room]);
}
