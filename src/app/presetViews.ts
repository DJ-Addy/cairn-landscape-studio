import { DEFAULT_SHAPE } from '../scene/defaults';
import type { CameraState, MaterialId, Scene, TerrainPresetId, TerrainShapeState } from '../scene/types';
import { normalizeShape } from '../scene/validate';
import { TERRAIN_PRESETS } from '../terrain/presets';
import { shapesEqual } from '../terrain/shape';
import { withFogForTerrain } from './skySun';

/**
 * The camera tilt and distance each terrain preset is framed with when it is picked (the yaw
 * is kept). Spires read best from low over the water with the horizon behind them; tablelands
 * and gorges need a higher view, or they show only as a wall of cliffs; the low sand sea of
 * Dunes needs a low, close view, or it shows only as a small patch in a flat desert.
 */
export const PRESET_VIEWS: Record<TerrainPresetId, Pick<CameraState, 'pitch' | 'distance'>> = {
  peaks: { pitch: 7, distance: 2.2 },
  mesa: { pitch: 12, distance: 2.7 },
  dunes: { pitch: 8, distance: 1.9 },
  archipelago: { pitch: 12, distance: 2.6 },
  canyon: { pitch: 16, distance: 2.8 },
};

/** The look a preset suggests besides its framing: a material, and the water switched on or off. */
export interface PresetLook {
  material?: MaterialId;
  water?: boolean;
  /**
   * The level the water comes in at when it is switched on over this terrain while the current
   * level would cover the preset's highest point (see withWaterSwitched).
   */
  waterLevel?: number;
  /** Says what the pick does besides the terrain and framing, for the preset's hint. */
  note: string;
}

/**
 * Presets that only read right with their own look. A sand sea needs sand and no sea, so
 * Dunes brings Sandstone with the water off. Every other preset keeps the current material
 * and water, so a look the user chose survives a change of terrain.
 */
export const PRESET_LOOKS: Partial<Record<TerrainPresetId, PresetLook>> = {
  // The dune field tops out at relief 0.18; at 0.08 the troughs flood into lagoons between the ridges.
  dunes: { material: 'sandstone', water: false, waterLevel: 0.08, note: 'Starts afresh in Sandstone, water off, Shape reset; objects stay.' },
};

/** The preset hint's note when the preset brings no look of its own. */
export const PRESET_DEFAULT_NOTE = 'Starts afresh at this seed, Shape reset; objects stay.';

/**
 * The scene with the water switched on or off. Switching it on never drowns the whole terrain:
 * when the level is at or above the preset's highest point (the low sand sea of Dunes under the
 * default sea level), the water comes in at the preset's suggested level instead.
 */
export function withWaterSwitched(s: Scene, enabled: boolean): Scene {
  const suggested = PRESET_LOOKS[s.terrain.preset]?.waterLevel;
  const drowned = s.water.level >= TERRAIN_PRESETS[s.terrain.preset].relief;
  const level = enabled && suggested !== undefined && drowned ? suggested : s.water.level;
  return { ...s, water: { enabled, level } };
}

/**
 * The scene after Randomize: a fresh terrain of the same preset at a new seed, sculpting
 * cleared. Everything else stays: the terrain shape (terrain-shaping R6.2, so Randomize explores
 * seeds under the shape the user set) and the placed objects (objects spec R10.1), which keep
 * their (u, v) while the renderer seats them on the new ground.
 */
export function withTerrainSeed(s: Scene, seed: number): Scene {
  return { ...s, terrain: { ...s.terrain, seed, strokes: [] } };
}

/**
 * The scene after picking a terrain preset: a fresh terrain at the current seed with the shape
 * reset to DEFAULT_SHAPE (terrain-shaping R6.1: a pick starts afresh, as the tile shows), the
 * preset's framing (yaw kept) and its suggested look, and any fog moved to keep its share of the
 * new land (withFogForTerrain), all in one update, so one undo step. Placed objects stay where
 * they are (objects spec R10.1) and sit on the new ground.
 */
export function withTerrainPreset(s: Scene, id: TerrainPresetId): Scene {
  const look = PRESET_LOOKS[id];
  return {
    ...s,
    terrain: { seed: s.terrain.seed, preset: id, strokes: [], shape: DEFAULT_SHAPE },
    camera: { ...s.camera, ...PRESET_VIEWS[id] },
    material: look?.material && look.material !== s.material.id ? { id: look.material } : s.material,
    water: look?.water !== undefined && look.water !== s.water.enabled ? { ...s.water, enabled: look.water } : s.water,
    sky: withFogForTerrain(s.sky, s.terrain.preset, id),
  };
}

/**
 * Some Shape values changed (a Shape slider), clamped and snapped like a link (normalizeShape),
 * so the in-memory scene always reopens exactly from its link. Returns the same scene when
 * nothing changes, so the store records no empty undo step.
 */
export function withShape(s: Scene, patch: Partial<TerrainShapeState>): Scene {
  const shape = normalizeShape({ ...s.terrain.shape, ...patch });
  if (shapesEqual(shape, s.terrain.shape)) return s;
  return { ...s, terrain: { ...s.terrain, shape } };
}
