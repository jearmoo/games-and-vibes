import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';
import type { InterferenceGameView } from '@games/interference-shared';

const HIDDEN_TEXT = 'Hold to see your role';
/** Same length and one line each, so a held bar has the same shape whichever role it shows. */
const HONEST_TEXT = 'Honest: help the guesser get it';
const SABOTEUR_TEXT = 'Saboteur: steer the guess wrong';
const REVEAL_KEYS = new Set([' ', 'Enter']);
const CROSS_FADE = { duration: 0.15 } as const;
/** A press must last this long before the role shows, so a tap or the start of a scroll reveals nothing. */
const HOLD_DELAY_MS = 200;
/** Moving the pointer further than this before the delay ends cancels the reveal. */
const HOLD_SLOP_PX = 8;

/**
 * SOLO: the same neutral bar for every clue giver, honest or saboteur. The role shows only while it is held (a press
 * of HOLD_DELAY_MS without moving, or Space or Enter). The bar has a fixed height and both role texts are one line of
 * the same length, so its size, shape, colors and place never differ between roles. Vertical swipes scroll the page.
 */
export default function RoleReveal({ game, compact = false }: { game: InterferenceGameView; compact?: boolean }) {
  const [held, setHeld] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const roleText = game.isSaboteur ? SABOTEUR_TEXT : HONEST_TEXT;

  const hide = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    pressStart.current = null;
    setHeld(false);
  };
  useEffect(
    () => () => {
      if (holdTimer.current) clearTimeout(holdTimer.current);
    },
    [],
  );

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
    if (!e.repeat) setHeld(true);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (REVEAL_KEYS.has(e.key)) hide();
  };

  return (
    <button
      type="button"
      aria-label={held ? roleText : HIDDEN_TEXT}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={hide}
      onPointerLeave={hide}
      onPointerCancel={hide}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={hide}
      onContextMenu={(e) => e.preventDefault()}
      className={`w-full h-12 flex items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-surface-raised px-4 text-center select-none touch-pan-y [-webkit-touch-callout:none] ${
        compact ? 'text-xs' : 'text-sm'
      }`}
    >
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={held ? 'role' : 'hidden'}
          {...fadeInMotion}
          exit={{ opacity: 0 }}
          transition={CROSS_FADE}
          aria-hidden="true"
          className={`block truncate ${held ? 'text-white' : 'text-gray-400 tracking-wider'}`}
        >
          {held ? roleText : HIDDEN_TEXT}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}
