/**
 * Keeps the address bar's #scene= link in step with the scene (debounced, replaceState, so
 * no history entries and no hashchange), so a reload or a copied address bar never loses work.
 */
import { sceneToUrl } from '../scene/serialize';
import { getScene, subscribe } from '../scene/store';

const DEBOUNCE_MS = 700;

export function syncUrlWithScene(): () => void {
  let last = getScene();
  let timer = 0;
  const unsubscribe = subscribe(() => {
    const scene = getScene();
    if (scene === last) return;
    last = scene;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      try {
        window.history.replaceState(window.history.state, '', sceneToUrl(scene));
      } catch {
        // Sandboxed frames can refuse; the Copy link button still works.
      }
    }, DEBOUNCE_MS);
  });
  return () => {
    unsubscribe();
    window.clearTimeout(timer);
  };
}
