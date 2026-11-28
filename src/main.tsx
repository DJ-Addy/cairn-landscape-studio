/**
 * Cairn entry: create the engine (renderer + live heightmap) before React mounts, so the
 * canvas survives layout switches and StrictMode, then mount the studio. Without WebGL2,
 * show a friendly notice instead.
 */
import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { App } from './app/App';
import { Engine } from './app/engine';
import { syncUrlWithScene } from './app/urlSync';
import { getScene, listenForSceneLinks } from './scene/store';
import { Unsupported } from './ui/Unsupported';

type CairnWindow = Window & { __cairn?: Record<string, unknown> };

function mount(root: Root, engine: Engine, ready: boolean): void {
  root.render(
    <StrictMode>
      <App engine={engine} ready={ready} />
    </StrictMode>,
  );
}

function boot(): void {
  const w = window as CairnWindow;
  const root = createRoot(document.getElementById('root')!);
  let engine: Engine;
  try {
    engine = new Engine({
      onFirstFrame: () => {
        mount(root, engine, true);
        w.__cairn = {
          ready: true,
          scene: () => getScene(),
          status: () => engine.getStatus(),
          previewMs: () => engine.getPreviewMs(),
          // Test hooks for scripts/e2e.mjs.
          heights: () => engine.heightChecksum(),
          frames: () => engine.previewFrames(),
        };
      },
    });
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    w.__cairn = { ready: false, error };
    root.render(<Unsupported message={error} />);
    return;
  }
  listenForSceneLinks();
  syncUrlWithScene();
  mount(root, engine, false);
  engine.start();
}

boot();
