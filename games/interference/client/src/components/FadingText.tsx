import type { ReactNode } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';

const TEXT_FADE = { duration: 0.35, ease: 'easeOut' } as const;

/**
 * Text that cross fades whenever `id` changes. The old and the new text share one grid cell, so nothing jumps while
 * both are there. No children fades the old text out.
 */
export default function FadingText({
  id,
  children,
  className = '',
}: {
  id: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <span className={`grid ${className}`}>
      <AnimatePresence initial={false}>{children && <FadingLine key={id}>{children}</FadingLine>}</AnimatePresence>
    </span>
  );
}

function FadingLine({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  return (
    <motion.span
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={TEXT_FADE}
      aria-hidden={!present}
      className="col-start-1 row-start-1 min-w-0"
    >
      {children}
    </motion.span>
  );
}
