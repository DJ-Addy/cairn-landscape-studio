import { useSyncExternalStore } from 'react';

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/**
 * The view-only phone viewer: a touch screen that is small in either orientation (a phone held
 * upright or sideways, a small tablet upright). A mouse or trackpad window never gets it, however
 * narrow or zoomed: it keeps every edit control in the stacked editor (studio.css) instead.
 */
export const NARROW_QUERY = '(pointer: coarse) and (max-width: 940px), (pointer: coarse) and (max-height: 500px)';

/**
 * The stacked editor: one scrolling column instead of three (the same media query as the
 * stacked block in studio.css; keep the two in step). A paged slab shows all its pages there.
 */
export const STACKED_QUERY = '(max-width: 900px), (max-height: 540px)';
