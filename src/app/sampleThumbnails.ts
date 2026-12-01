/**
 * The sample gallery's thumbnails (sample-gallery spec R5): a still of each sample's own scene,
 * rendered by the live renderer's scene shader (Engine.startStill, then Engine.readStill once the
 * GPU has drawn it, so the main thread never waits), reduced to 256 x 144 and
 * kept as a JPEG data URL for the page load.
 *
 * Never on the critical path: the hook only works while it is enabled (after the first lit
 * frame, with the strip shown, outside the phone viewer), one step per idle callback (a
 * sample's heightmap in one, drawing its still in a later one, reading it back once the GPU has
 * finished it in another), and a heightmap or a still starts only while the view is quiet, so
 * an orbit drag never meets one. A sample whose objects program is still
 * compiling in the background is 'busy': it goes to the back of the queue and the others go on,
 * and meanwhile its tile shows a provisional still of the sample without its objects (drawn with
 * the plain preview program, which is always ready), so on a cold shader cache every tile shows
 * its sky, land, water and material within seconds and the objects arrive with the full still.
 */
import { useEffect, useState } from 'react';
import { SAMPLE_IDS, sampleById, type SampleId } from '../scene/samples';
import { buildHeightmap } from '../terrain';
import type { Engine } from './engine';
import { stillKey, type SampleThumb } from './gallery';
import { idle } from './thumbnails';

/** Size of the rendered still (2x supersampled) and of the thumbnail it is reduced to. */
export const STILL_WIDTH = 512;
export const STILL_HEIGHT = 288;
export const THUMB_WIDTH = 256;
export const THUMB_HEIGHT = 144;
/** Failed attempts (a 'failed' still or an encoding error) after which a sample keeps its placeholder. */
export const MAX_STILL_ATTEMPTS = 3;
/** Wait before trying a busy still again (its program compiling, a render shown). */
const BUSY_RETRY_MS = 250;
/** Wait before looking again while the view is moving. */
const MOVING_RETRY_MS = 120;

type Thumbs = Partial<Record<SampleId, SampleThumb>>;

/**
 * Thumbnails made this page load, by stillKey: the sample's id and terrain shape, so a still is
 * never shown for another shape (hiding and showing the strip renders none again).
 */
const cache = new Map<string, string>();
/** Provisional stills of samples with objects, drawn without them while their program compiles. */
const partial = new Map<string, string>();
/** Test hook (window.__cairn.partialStills): provisional stills read back this page load. */
let partialCount = 0;
export function partialStillsDrawn(): number {
  return partialCount;
}
const keyOf = (id: SampleId): string | null => {
  const sample = sampleById(id);
  return sample ? stillKey(sample) : null;
};
const hasStill = (id: SampleId): boolean => {
  const key = keyOf(id);
  return key !== null && cache.has(key);
};
/** Heightmaps built and waiting for their still. */
const heights = new Map<SampleId, Float32Array>();
const failures = new Map<SampleId, number>();
let canvases: { big: HTMLCanvasElement; small: HTMLCanvasElement } | null = null;

function cached(): Thumbs {
  const out: Thumbs = {};
  for (const id of SAMPLE_IDS) {
    const key = keyOf(id);
    if (key === null) continue;
    const url = cache.get(key);
    const bare = partial.get(key);
    if (url) out[id] = { url, partial: false };
    else if (bare) out[id] = { url: bare, partial: true };
  }
  return out;
}

/** A still's pixels as a 256 x 144 JPEG data URL (smoothed down from the 2x still). */
function encode(pixels: Uint8ClampedArray, width: number, height: number): string {
  if (!canvases) {
    canvases = { big: document.createElement('canvas'), small: document.createElement('canvas') };
    canvases.small.width = THUMB_WIDTH;
    canvases.small.height = THUMB_HEIGHT;
  }
  const { big, small } = canvases;
  if (big.width !== width || big.height !== height) {
    big.width = width;
    big.height = height;
  }
  // Canvases kept in main memory, so the encode never waits on the GPU process (thumbnails.ts).
  const bctx = big.getContext('2d', { willReadFrequently: true });
  const sctx = small.getContext('2d', { willReadFrequently: true });
  if (!bctx || !sctx) throw new Error('no 2D canvas');
  bctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(big, 0, 0, THUMB_WIDTH, THUMB_HEIGHT);
  const url = small.toDataURL('image/jpeg', 0.85);
  if (!url.startsWith('data:image/')) throw new Error('the thumbnail did not encode');
  return url;
}

/**
 * JPEG data URLs of the samples' stills, filling in while `enabled`. Cached for the page load,
 * so hiding and showing the strip, or switching layouts, never renders a still again.
 */
export function useSampleThumbnails(engine: Engine, enabled: boolean): Thumbs {
  const [thumbs, setThumbs] = useState<Thumbs>(cached);

  useEffect(() => {
    if (!enabled) return;
    const queue = SAMPLE_IDS.filter((id) => !hasStill(id) && (failures.get(id) ?? 0) < MAX_STILL_ATTEMPTS);
    let stopped = false;
    let cancel: () => void = () => {};

    const schedule = (delayMs = 0) => {
      if (stopped || queue.length === 0) return;
      if (delayMs <= 0) {
        cancel = idle(step);
        return;
      }
      const t = window.setTimeout(() => {
        if (!stopped) cancel = idle(step);
      }, delayMs);
      cancel = () => window.clearTimeout(t);
    };

    const drop = (id: SampleId) => {
      const i = queue.indexOf(id);
      if (i >= 0) queue.splice(i, 1);
    };

    const fail = (id: SampleId, err?: unknown) => {
      const n = (failures.get(id) ?? 0) + 1;
      failures.set(id, n);
      if (n === 1) console.warn('[cairn] sample thumbnail failed', id, err ?? '');
      if (n >= MAX_STILL_ATTEMPTS) {
        drop(id);
        heights.delete(id);
      }
    };

    /** The sample whose still is drawn and waiting for its readback, and whether it is the provisional one. */
    let reading: { id: SampleId; bare: boolean } | null = null;

    function step(): void {
      if (stopped) return;
      if (reading) {
        // The readback: a few milliseconds of copying once the GPU has finished the still.
        const { id, bare } = reading;
        const r = engine.readStill();
        if (r.status === 'pending') return schedule();
        reading = null;
        if (r.status === 'ok') {
          try {
            const key = keyOf(id);
            if (key !== null) (bare ? partial : cache).set(key, encode(r.pixels, r.width, r.height));
            if (bare) {
              partialCount++;
            } else {
              heights.delete(id);
              drop(id);
            }
            setThumbs(cached());
          } catch (err) {
            fail(id, err);
          }
        } else if (r.status === 'failed') {
          fail(id);
        }
        // 'busy': the context was lost meanwhile; the sample is drawn again.
        return schedule();
      }
      const id = queue[0];
      const sample = id && sampleById(id);
      if (!id || !sample) return;
      // Neither a heightmap build nor a still starts while the view moves.
      if (!engine.isQuiet()) return schedule(MOVING_RETRY_MS);
      const h = heights.get(id);
      if (!h) {
        heights.set(id, buildHeightmap(sample.scene.terrain, { remember: false }));
        return schedule();
      }
      const started = engine.startStill(sample.scene, h, STILL_WIDTH, STILL_HEIGHT);
      if (started === 'busy') {
        // Its program is still compiling (or a render is shown): let the others go first. A
        // sample with objects shows a still without them meanwhile, once (the plain preview
        // program draws it; the full still replaces it when the objects program is linked).
        queue.push(queue.shift()!);
        const key = keyOf(id);
        if (sample.scene.objects.length > 0 && key !== null && !partial.has(key)) {
          const bare = engine.startStill({ ...sample.scene, objects: [] }, h, STILL_WIDTH, STILL_HEIGHT);
          if (bare === 'started') {
            reading = { id, bare: true };
            return schedule();
          }
        }
        return schedule(BUSY_RETRY_MS);
      }
      if (started === 'started') reading = { id, bare: false };
      else fail(id);
      schedule();
    }

    setThumbs(cached());
    schedule();
    return () => {
      stopped = true;
      cancel();
    };
  }, [engine, enabled]);

  return thumbs;
}
