import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { InterferenceMode } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';

const ROLES = {
  constructive: {
    name: 'Constructive',
    goal: 'Help the guesser get it',
    border: 'border-sun',
    text: 'text-sun',
  },
  destructive: {
    name: 'Destructive',
    goal: 'Steer the guess wrong',
    border: 'border-coral',
    text: 'text-coral',
  },
} as const;

const REVEAL_KEYS = new Set([' ', 'Enter']);
/** A press must last this long before the card opens, so a tap or the start of a scroll shows nothing. */
const HOLD_DELAY_MS = 200;
/** Moving the pointer further than this before the delay ends cancels the reveal. */
const HOLD_SLOP_PX = 8;

/**
 * A clue giver's secret word, and in SOLO their role, shown together only while the card is held (or Space or Enter is).
 * The hidden content keeps its space, so the card does not resize under the finger. Vertical swipes scroll the page.
 */
export default function SecretCard({ game, compact = false }: { game: InterferenceGameView; compact?: boolean }) {
  const [held, setHeld] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const solo = game.mode === InterferenceMode.SOLO;
  const role = game.isDestructive ? ROLES.destructive : ROLES.constructive;
  const hint = solo ? 'Hold to see the word and your role' : 'Hold to see the word';

  const cancelTimer = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
  };
  useEffect(() => cancelTimer, []);
  const hide = () => {
    cancelTimer();
    setHeld(false);
  };

  const onPointerDown = (e: PointerEvent) => {
    hide();
    pressStart.current = { x: e.clientX, y: e.clientY };
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null;
      setHeld(true);
    }, HOLD_DELAY_MS);
  };
  const onPointerMove = (e: PointerEvent) => {
    const start = pressStart.current;
    if (!start || !holdTimer.current) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > HOLD_SLOP_PX) hide();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!REVEAL_KEYS.has(e.key)) return;
    e.preventDefault();
    setHeld(true);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (REVEAL_KEYS.has(e.key)) hide();
  };

  const spoken = solo ? `Word: ${game.secretWord}. ${role.name}: ${role.goal}` : `Word: ${game.secretWord}`;
  const openBorder = solo ? role.border : 'border-foam';

  return (
    <button
      type="button"
      aria-label={held ? spoken : hint}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={hide}
      onPointerLeave={hide}
      onPointerCancel={hide}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={hide}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative w-full shrink-0 rounded border-[1.5px] bg-deep text-center px-4 transition-colors duration-150 select-none touch-pan-y [-webkit-touch-callout:none] ${
        compact ? 'py-2' : 'py-3'
      } ${held ? openBorder : 'border-haze'}`}
    >
      <div aria-hidden="true" className={`transition-opacity duration-150 ${held ? '' : 'opacity-0'}`}>
        {/* Compact puts the word and the role on one line. By then the goal is known, so it is left out. */}
        <div className={compact ? 'flex flex-wrap items-baseline justify-center gap-x-3' : ''}>
          <div className={`min-w-0 font-light text-foam break-words ${compact ? 'text-xl' : 'text-4xl'}`}>
            {game.secretWord}
          </div>
          {solo && (
            <div className="flex flex-wrap items-baseline justify-center gap-x-2">
              <div className={`text-xl font-light ${role.text}`}>{role.name}</div>
              {!compact && <div className="text-sm text-mist">{role.goal}</div>}
            </div>
          )}
        </div>
      </div>
      <div
        aria-hidden="true"
        className={`absolute inset-0 flex items-center justify-center px-4 text-foam transition-opacity duration-150 ${
          compact ? 'text-sm' : 'text-base'
        } ${held ? 'opacity-0' : ''}`}
      >
        {hint}
      </div>
    </button>
  );
}
