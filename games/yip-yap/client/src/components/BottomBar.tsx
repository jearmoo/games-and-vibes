import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Action bar pinned to the bottom of the screen, above the home indicator. It never covers content: a spacer of the
 * bar's measured height ends the scroll area, so the last row of words always scrolls clear of it.
 */
export default function BottomBar({ children }: { children: ReactNode }) {
  const barRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const measure = () => setHeight(bar.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div aria-hidden className="shrink-0" style={{ height }} />
      {createPortal(
        <div
          ref={barRef}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#080c18]/95 backdrop-blur-md pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pl-[max(env(safe-area-inset-left),1rem)] pr-[max(env(safe-area-inset-right),1rem)]"
        >
          <div className="max-w-3xl mx-auto w-full">{children}</div>
        </div>,
        document.body,
      )}
    </>
  );
}
