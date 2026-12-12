import { useLayoutEffect, useRef } from 'react';

/** Largest whole pixel size in [minPx, maxPx] for which fits(size) holds, or minPx when none does. */
export function largestFittingSize({
  minPx,
  maxPx,
  fits,
}: {
  minPx: number;
  maxPx: number;
  fits: (px: number) => boolean;
}): number {
  let low = minPx;
  let high = maxPx;
  let best = minPx;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (fits(mid)) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best;
}

/**
 * Sizes the text element to the largest font that fits its box, wrapping only at word boundaries.
 * When even minPx overflows (one very long word), words may break anywhere so nothing is clipped.
 * Refits when the text changes, the box resizes, or the web font finishes loading.
 */
export function useFitText<Box extends HTMLElement, Text extends HTMLElement>({
  text,
  minPx,
  maxPx,
}: {
  text: string;
  minPx: number;
  maxPx: number;
}) {
  const boxRef = useRef<Box>(null);
  const textRef = useRef<Text>(null);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const el = textRef.current;
    if (!box || !el) return;

    const fit = () => {
      const fits = (px: number) => {
        el.style.fontSize = `${px}px`;
        return el.scrollWidth <= box.clientWidth && el.scrollHeight <= box.clientHeight;
      };
      el.style.overflowWrap = 'normal';
      const size = largestFittingSize({ minPx, maxPx, fits });
      el.style.fontSize = `${size}px`;
      if (!fits(size)) el.style.overflowWrap = 'anywhere';
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    let active = true;
    void document.fonts.ready.then(() => {
      if (active) fit();
    });
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [text, minPx, maxPx]);

  return { boxRef, textRef };
}
