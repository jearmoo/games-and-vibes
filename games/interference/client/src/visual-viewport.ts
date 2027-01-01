import { useEffect } from 'react';

/**
 * Sizes the app to the visible area. Android Chrome already shrinks the layout for the keyboard
 * (interactive-widget=resizes-content in index.html); iOS Safari only shrinks the visual viewport and scrolls the page,
 * so this sets --app-height to the visual viewport height and scrolls the page back to the top, which keeps a pinned
 * input at the bottom of what is visible.
 */
export function useVisualViewportHeight(): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const update = () => {
      root.style.setProperty('--app-height', `${viewport.height}px`);
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      root.style.removeProperty('--app-height');
    };
  }, []);
}
