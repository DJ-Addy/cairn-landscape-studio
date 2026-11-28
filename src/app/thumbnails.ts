/**
 * Shaded-relief thumbnails for the terrain preset tiles, at the current seed.
 * Generated lazily during idle time (one preset per slot, never on the critical path to
 * the first frame) and cached by seed and preset.
 */
import { useEffect, useState } from 'react';
import { TERRAIN_PRESET_IDS, type TerrainPresetId } from '../scene/types';
import { generateBase, reliefThumbnail } from '../terrain';

const THUMB_SIZE = 128;
const cache = new Map<string, string>();
const key = (seed: number, preset: TerrainPresetId) => `${seed >>> 0}:${preset}`;

type Thumbs = Partial<Record<TerrainPresetId, string>>;

function idle(fn: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(fn, { timeout: 600 });
    return () => cancelIdleCallback(id);
  }
  const id = window.setTimeout(fn, 30);
  return () => window.clearTimeout(id);
}

function makeThumbnail(seed: number, preset: TerrainPresetId): string {
  const pixels = reliefThumbnail(generateBase(seed, preset), THUMB_SIZE);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = THUMB_SIZE;
  const ctx = canvas.getContext('2d');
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
          const url = makeThumbnail(seed, id);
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
