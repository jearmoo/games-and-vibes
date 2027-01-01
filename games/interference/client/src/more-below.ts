import { useEffect, useRef, useState } from 'react';

/** Content hidden under the bottom edge by less than this does not count as more to scroll to. */
const HIDDEN_SLACK_PX = 8;

/** Height of the content as laid out. Unlike scrollHeight it ignores rows still sliding into place. */
function contentHeight(el: HTMLElement): number {
  const first = el.firstElementChild as HTMLElement | null;
  const last = el.lastElementChild as HTMLElement | null;
  if (!first || !last) return 0;
  return last.offsetTop + last.offsetHeight - first.offsetTop;
}

/**
 * For a list that scrolls inside its own area. `more` is true while rows are hidden under the bottom edge, so the list
 * can fade its last visible row (the `more-below` class) and a full room never looks like a short one.
 */
export function useMoreBelow<T extends HTMLElement>(): { ref: React.RefObject<T>; moreBelow: string } {
  const ref = useRef<T>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setMore(contentHeight(el) - el.scrollTop - el.clientHeight > HIDDEN_SLACK_PX);
    check();
    el.addEventListener('scroll', check, { passive: true });
    const resized = new ResizeObserver(check);
    resized.observe(el);
    const changed = new MutationObserver(check);
    changed.observe(el, { childList: true, subtree: true });
    return () => {
      el.removeEventListener('scroll', check);
      resized.disconnect();
      changed.disconnect();
    };
  }, []);

  return { ref, moreBelow: more ? 'more-below' : '' };
}
