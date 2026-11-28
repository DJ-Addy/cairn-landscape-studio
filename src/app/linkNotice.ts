/**
 * What happens when a #scene= link cannot be read (cut short by a chat app, mangled, not a
 * scene): say so in a toast, and take the unreadable link out of the address bar so a reload
 * or a copied address does not carry it on.
 */
import { DEFAULT_SCENE } from '../scene/defaults';
import { readSceneLink, sceneToUrl } from '../scene/serialize';
import { getScene } from '../scene/store';
import { scenesEqual } from '../scene/validate';
import { showToast } from './toasts';

/** Shown at boot: the store fell back to the default scene. */
export const BAD_LINK_AT_BOOT = 'That link could not be read, so Cairn opened the default scene.';
/** Shown when an unreadable link is pasted into an open tab: the scene on screen is kept. */
export const BAD_LINK_PASTED = 'That link could not be read, so Cairn kept the scene you had open.';

const NOTICE_MS = 6500;

function replaceAddress(url: string): void {
  try {
    window.history.replaceState(window.history.state, '', url);
  } catch {
    // Sandboxed frames can refuse; the notice still explains what happened.
  }
}

/** The address of the page without its hash, or with the open scene's link once it was edited. */
function addressForCurrentScene(): string {
  const scene = getScene();
  const base = `${location.origin}${location.pathname}${location.search}`;
  return scenesEqual(scene, DEFAULT_SCENE) ? base : sceneToUrl(scene);
}

/**
 * Checks the page's own link at boot (before anything rewrites the address). Returns a
 * function that shows the notice, to call once the studio is on screen, or null when the
 * link was fine or absent.
 */
export function checkBootLink(): (() => void) | null {
  const link = readSceneLink();
  if (link.status === 'ok') {
    // A readable link that a chat app decorated (a trailing '.' or ')'): show the clean link in
    // the address bar, so a reload or a copied address does not carry the junk on.
    const clean = sceneToUrl(link.scene);
    if (clean !== location.href) replaceAddress(clean);
    return null;
  }
  if (link.status !== 'invalid') return null;
  replaceAddress(addressForCurrentScene());
  return () => showToast(BAD_LINK_AT_BOOT, { tone: 'info', ms: NOTICE_MS });
}

/** For listenForSceneLinks: an unreadable link was pasted into the open tab. */
export function onUnreadablePastedLink(): void {
  replaceAddress(addressForCurrentScene());
  showToast(BAD_LINK_PASTED, { tone: 'info', ms: NOTICE_MS });
}
