/**
 * Cairn entry: create the engine (renderer + live heightmap) before React mounts, so the
 * canvas survives layout switches and StrictMode, then mount the studio. Without WebGL2,
 * show a friendly notice instead.
 */
import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { App } from './app/App';
import { Engine } from './app/engine';
import { checkBootLink, onUnreadablePastedLink } from './app/linkNotice';
import { partialStillsDrawn } from './app/sampleThumbnails';
import { lastToastText } from './app/toasts';
import { syncUrlWithScene } from './app/urlSync';
import { readSceneLink } from './scene/serialize';
import { getScene, listenForSceneLinks } from './scene/store';
import { Unsupported } from './ui/Unsupported';

type CairnWindow = Window & { __cairn?: Record<string, unknown> };

function mount(root: Root, engine: Engine, ready: boolean, arrivedOnLink: boolean): void {
  root.render(
    <StrictMode>
      <App engine={engine} ready={ready} arrivedOnLink={arrivedOnLink} />
    </StrictMode>,
  );
}

function boot(): void {
  const w = window as CairnWindow;
  // Read before checkBootLink clears an unreadable hash and before urlSync rewrites the address:
  // a visitor who arrived on any #scene= link does not get the samples strip (sample-gallery R4.2).
  const arrivedOnLink = readSceneLink().status !== 'none';
  // An unreadable #scene= link already fell back to the default scene in the store; say so
  // once the studio is on screen, and take the bad link out of the address bar now.
  const badLinkNotice = checkBootLink();
  const root = createRoot(document.getElementById('root')!);
  let engine: Engine;
  try {
    engine = new Engine({
      onFirstFrame: () => {
        // The canvas's CSS size the first lit frame was drawn at (sample-gallery R4.1: the strip is
        // in the first layout, so the canvas never resizes after this frame).
        const firstCanvas = document.querySelector('canvas');
        const readyCanvas = firstCanvas ? { w: firstCanvas.clientWidth, h: firstCanvas.clientHeight } : null;
        mount(root, engine, true, arrivedOnLink);
        w.__cairn = {
          ready: true,
          /** performance.now() of the first lit frame (the sample thumbnails are timed from it). */
          readyAt: performance.now(),
          readyCanvas,
          /** Gallery stills rendered since boot (the provisional ones included). */
          stills: () => engine.stillsDrawn(),
          /** Of those, provisional stills of a sample without its objects (its objects program still compiling). */
          partialStills: () => partialStillsDrawn(),
          scene: () => getScene(),
          status: () => engine.getStatus(),
          previewMs: () => engine.getPreviewMs(),
          // Test hooks for scripts/e2e.mjs.
          heights: () => engine.heightChecksum(),
          frames: () => engine.previewFrames(),
          /** The text of the latest toast (it stays readable after the toast fades). */
          lastToast: () => lastToastText(),
          /** The final render's frame on the canvas in CSS px, with the preview's fovScale. */
          frame: () => engine.getFrameFit(),
          /** The selected object's index, or null (objects spec R8). */
          selection: () => engine.getSelection(),
          /** Each object's bounding-sphere centre in world space, on the live heightmap. */
          objectCentres: () => engine.objectCentres(),
          /** True while the scene has objects the preview cannot draw yet (their program is compiling). */
          objectsPending: () => engine.objectsPending(),
        };
        badLinkNotice?.();
      },
    });
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    w.__cairn = { ready: false, error };
    root.render(<Unsupported message={error} />);
    return;
  }
  listenForSceneLinks(onUnreadablePastedLink);
  syncUrlWithScene();
  mount(root, engine, false, arrivedOnLink);
  engine.start();
}

boot();
