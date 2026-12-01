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
import { SCENE_VERSION, type AtmosphereState, type Scene, type SceneObject, type TerrainShapeState } from './types';

/** Freezes a value and everything inside it (exported for the sample gallery's built scenes). */
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/**
 * Neutral atmosphere: each sky preset's own cloud deck at its own height, and no ground fog.
 * At these values every scene renders exactly as it did before the atmosphere controls, and a
 * share link leaves the block out (atmosphere spec R5.5). On the 0.001 grid, like haze.
 */
export const DEFAULT_ATMOSPHERE: AtmosphereState = deepFreeze({
  clouds: { coverage: 0.5, altitude: 0.5 },
  fog: { density: 0, height: 0.3 },
});

/**
 * Neutral shape: the terrain exactly as the preset makes it, and a share link leaves it out
 * (terrain-shaping spec R8.3). Flatten (terraceStrength) is 1, so moving Terraces alone
 * terraces the land; Terraces 0 is the off switch.
 */
export const DEFAULT_SHAPE: TerrainShapeState = deepFreeze({ roughness: 1, erosion: 0, terraces: 0, terraceStrength: 1 });

/**
 * What Add places, and the per-field fallback when a link holds an unreadable object: a small
 * polished-stone sphere resting on the ground (objects spec). On the link grid.
 */
export const DEFAULT_OBJECT: SceneObject = deepFreeze({
  kind: 'sphere',
  material: 'polishedStone',
  u: 0.5,
  v: 0.5,
  lift: 0,
  size: 0.08,
  yaw: 0,
});

/**
 * Frozen so that an accidental in-place mutation (forbidden for every Scene, see types.ts)
 * fails loudly instead of silently changing the defaults for the whole session.
 */
export const DEFAULT_SCENE: Scene = deepFreeze({
  v: SCENE_VERSION,
  terrain: { seed: 1234, preset: 'peaks', strokes: [], shape: DEFAULT_SHAPE },
  sky: { preset: 'clear', sun: { azimuth: 170, elevation: 12 }, haze: 0.2, atmosphere: DEFAULT_ATMOSPHERE },
  material: { id: 'alpine' },
  water: { enabled: true, level: 0.2 },
  camera: { yaw: 120, pitch: 7, distance: 2.2, fov: 42 },
  objects: [],
});
