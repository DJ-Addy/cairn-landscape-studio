/**
 * Shaded-relief thumbnails for the terrain preset tiles, at the current seed.
 * Generated lazily during idle time (one preset per slot, never on the critical path to
 * the first frame) and cached by seed, preset and shape. A tile shows what picking it produces,
 * and a pick resets the shape (terrain-shaping R6.1), so the tiles ask for DEFAULT_SHAPE; the
 * key still holds the shape, so an image made for one shape is never shown for another.
 */
import { useEffect, useState } from 'react';
import { DEFAULT_SHAPE } from '../scene/defaults';
import { TERRAIN_PRESET_IDS, type TerrainPresetId, type TerrainShapeState } from '../scene/types';
import { generateBase, reliefThumbnail, shapeKey } from '../terrain';

const THUMB_SIZE = 128;
const cache = new Map<string, string>();

/** The tile cache key: seed, preset and shape. */
export function thumbKey(seed: number, preset: TerrainPresetId, shape: TerrainShapeState): string {
  return `${seed >>> 0}:${preset}:${shapeKey(shape)}`;
}
const key = (seed: number, preset: TerrainPresetId) => thumbKey(seed, preset, DEFAULT_SHAPE);

type Thumbs = Partial<Record<TerrainPresetId, string>>;

/** Runs fn in an idle slot (a 600 ms timeout, or a 30 ms timer without requestIdleCallback); returns a cancel. */
export function idle(fn: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(fn, { timeout: 600 });
    return () => cancelIdleCallback(id);
  }
  const id = window.setTimeout(fn, 30);
  return () => window.clearTimeout(id);
}

function makeThumbnail(seed: number, preset: TerrainPresetId, shape: TerrainShapeState): string {
  const pixels = reliefThumbnail(generateBase(seed, preset, shape), THUMB_SIZE);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = THUMB_SIZE;
  // A canvas kept in main memory: an accelerated one makes putImageData and toDataURL wait on
  // the GPU process, which is busy compiling the final program in the first seconds after the
  // first lit frame (0.8 s for the first tile on a cold profile, against 0.1 to 0.2 s like this).
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), THUMB_SIZE, THUMB_SIZE), 0, 0);
  return canvas.toDataURL('image/png');
}

function cachedFor(seed: number): Thumbs {
  const out: Thumbs = {};
  for (const id of TERRAIN_PRESET_IDS) {
    const url = cache.get(key(seed, id));
    if (url) out[id] = url;
  }
  return out;
}

/** Thumbnails for every preset at this seed; fills in as they are generated. */
export function usePresetThumbnails(seed: number, enabled = true): Thumbs {
  const [thumbs, setThumbs] = useState<Thumbs>(() => cachedFor(seed));

  useEffect(() => {
    setThumbs(cachedFor(seed));
    if (!enabled) return;
    const todo = TERRAIN_PRESET_IDS.filter((id) => !cache.has(key(seed, id)));
    let cancel: () => void = () => {};
    const next = () => {
      const id = todo.shift();
      if (!id) return;
      cancel = idle(() => {
        try {
          const url = makeThumbnail(seed, id, DEFAULT_SHAPE);
          if (url) cache.set(key(seed, id), url);
          setThumbs(cachedFor(seed));
        } catch (err) {
          console.warn('[cairn] thumbnail failed', id, err);
        }
        next();
      });
    };
    next();
    return () => cancel();
  }, [seed, enabled]);

  return thumbs;
}
