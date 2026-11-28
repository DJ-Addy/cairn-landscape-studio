/**
 * The scene a first-time visitor sees: a classic late-afternoon landscape, already lit.
 * A low camera looks across calm water at a cluster of snow-tipped spires that rise above
 * the horizon, side-lit by a warm sun from the right, mirrored in the water under a clear
 * sky with drifting cloud. Chosen from a few dozen look-dev renders (seed, view, sun, haze).
 *
 * All the tunable numbers for the opening shot live in this one object. Every value must
 * already be normalized (in range, on the quantization grid; see validate.ts), which
 * validate.test.ts checks.
 */
import { SCENE_VERSION, type Scene } from './types';

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/**
 * Frozen so that an accidental in-place mutation (forbidden for every Scene, see types.ts)
 * fails loudly instead of silently changing the defaults for the whole session.
 */
export const DEFAULT_SCENE: Scene = deepFreeze({
  v: SCENE_VERSION,
  terrain: { seed: 1234, preset: 'peaks', strokes: [] },
  sky: { preset: 'clear', sun: { azimuth: 170, elevation: 20 }, haze: 0.3 },
  material: { id: 'alpine' },
  water: { enabled: true, level: 0.2 },
  camera: { yaw: 120, pitch: 7, distance: 2.2, fov: 42 },
});
