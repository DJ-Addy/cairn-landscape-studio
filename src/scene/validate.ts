/**
 * Scene validation. normalizeScene turns anything (a decoded share link, a hand-edited
 * object, garbage) into a valid Scene: it never throws, fills gaps from DEFAULT_SCENE,
 * clamps ranges and snaps values onto a coarse grid.
 *
 * The grid keeps share links short and makes normalization idempotent, which is what lets
 * the link round-trip be an exact equality: normalizeScene(normalizeScene(x)) deep-equals
 * normalizeScene(x) for every x.
 */
import {
  BRUSH_RADIUS_MAX,
  BRUSH_RADIUS_MIN,
  BRUSH_STRENGTH_MAX,
  BRUSH_STRENGTH_MIN,
  CAMERA_DISTANCE_MAX,
  CAMERA_DISTANCE_MIN,
  CAMERA_FOV_MAX,
  CAMERA_FOV_MIN,
  CAMERA_PITCH_MAX,
  CAMERA_PITCH_MIN,
  HAZE_MAX,
  HAZE_MIN,
  HEIGHTMAP_SIZE,
  SUN_ELEVATION_MAX,
  SUN_ELEVATION_MIN,
  WATER_LEVEL_MAX,
  WATER_LEVEL_MIN,
} from './constants';
import { DEFAULT_SCENE } from './defaults';
import { clamp } from './math';
import {
  BRUSH_MODES,
  MATERIAL_IDS,
  SCENE_VERSION,
  SKY_PRESET_IDS,
  TERRAIN_PRESET_IDS,
  type BrushMode,
  type BrushStroke,
  type CameraState,
  type Scene,
  type SkyState,
  type TerrainState,
  type WaterState,
} from './types';

/**
 * Most dab centres (x, y pairs) a scene may carry across all strokes. Past this, the oldest
 * strokes are dropped first so the most recent sculpting survives.
 */
export const MAX_STROKE_POINTS = 60_000;

/** Grid steps per unit for the quantized fields. */
const ANGLE_STEPS = 10; // 0.1 degree
const UNIT_STEPS = 1000; // haze, water level, camera distance: 0.001
const FOV_STEPS = 10; // 0.1 degree
const STRENGTH_STEPS = 100; // 0.01

type UnknownRecord = Record<string, unknown>;

const isRecord = (x: unknown): x is UnknownRecord =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

const isFiniteNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** JSON writes -0 as 0, so -0 must never survive or the link round-trip would not be exact. */
const noNegZero = (x: number): number => (x === 0 ? 0 : x);

const recordOrEmpty = (x: unknown): UnknownRecord => (isRecord(x) ? x : {});

function memberOf<T extends string>(x: unknown, ids: readonly T[], fallback: T): T {
  return typeof x === 'string' && (ids as readonly string[]).includes(x) ? (x as T) : fallback;
}

/**
 * Clamp, snap to 1/steps, clamp again. The second clamp keeps the result in range even if a
 * bound is not on the grid; clamping first keeps x * steps finite for huge inputs.
 */
function gridNumber(x: unknown, fallback: number, lo: number, hi: number, steps: number): number {
  if (!isFiniteNumber(x)) return fallback;
  return noNegZero(clamp(Math.round(clamp(x, lo, hi) * steps) / steps, lo, hi));
}

/** Wraps into [0, 360) on a 0.1 degree grid. Works in integer tenths so 359.97 becomes 0, not 360. */
function wrappedAngle(x: unknown, fallback: number): number {
  if (!isFiniteNumber(x)) return fallback;
  const tenths = Math.round((x % 360) * ANGLE_STEPS); // x % 360 is exact and keeps the product finite
  return noNegZero((((tenths % 3600) + 3600) % 3600) / ANGLE_STEPS);
}

function normalizeStroke(x: unknown): BrushStroke | null {
  if (!isRecord(x)) return null;
  const { mode, radius, strength, points } = x;
  if (typeof mode !== 'string' || !(BRUSH_MODES as readonly string[]).includes(mode)) return null;
  if (!isFiniteNumber(radius) || !isFiniteNumber(strength) || !Array.isArray(points)) return null;

  const count = points.length - (points.length % 2); // a dangling x without its y is dropped
  if (count === 0) return null;
  const outPoints: number[] = [];
  for (let i = 0; i < count; i++) {
    const p: unknown = points[i];
    if (!isFiniteNumber(p)) return null;
    outPoints.push(noNegZero(clamp(Math.round(p), 0, HEIGHTMAP_SIZE - 1)));
  }
  return {
    mode: mode as BrushMode,
    radius: noNegZero(clamp(Math.round(radius), BRUSH_RADIUS_MIN, BRUSH_RADIUS_MAX)),
    strength: gridNumber(strength, BRUSH_STRENGTH_MIN, BRUSH_STRENGTH_MIN, BRUSH_STRENGTH_MAX, STRENGTH_STEPS),
    points: outPoints,
  };
}

/** Keeps the newest strokes whose dab centres fit in MAX_STROKE_POINTS. */
function capStrokes(strokes: BrushStroke[]): BrushStroke[] {
  let total = 0;
  for (let i = strokes.length - 1; i >= 0; i--) {
    total += strokes[i].points.length / 2;
    if (total > MAX_STROKE_POINTS) return strokes.slice(i + 1);
  }
  return strokes;
}

function normalizeTerrain(x: unknown): TerrainState {
  const t = recordOrEmpty(x);
  const d = DEFAULT_SCENE.terrain;
  const rawStrokes: readonly unknown[] = Array.isArray(t.strokes) ? t.strokes : d.strokes;
  const strokes: BrushStroke[] = [];
  for (const raw of rawStrokes) {
    const stroke = normalizeStroke(raw);
    if (stroke) strokes.push(stroke);
  }
  return {
    seed: isFiniteNumber(t.seed) ? t.seed >>> 0 : d.seed,
    preset: memberOf(t.preset, TERRAIN_PRESET_IDS, d.preset),
    strokes: capStrokes(strokes),
  };
}

function normalizeSky(x: unknown): SkyState {
  const s = recordOrEmpty(x);
  const sun = recordOrEmpty(s.sun);
  const d = DEFAULT_SCENE.sky;
  return {
    preset: memberOf(s.preset, SKY_PRESET_IDS, d.preset),
    sun: {
      azimuth: wrappedAngle(sun.azimuth, d.sun.azimuth),
      elevation: gridNumber(sun.elevation, d.sun.elevation, SUN_ELEVATION_MIN, SUN_ELEVATION_MAX, ANGLE_STEPS),
    },
    haze: gridNumber(s.haze, d.haze, HAZE_MIN, HAZE_MAX, UNIT_STEPS),
  };
}

function normalizeWater(x: unknown): WaterState {
  const w = recordOrEmpty(x);
  const d = DEFAULT_SCENE.water;
  return {
    enabled: typeof w.enabled === 'boolean' ? w.enabled : d.enabled,
    level: gridNumber(w.level, d.level, WATER_LEVEL_MIN, WATER_LEVEL_MAX, UNIT_STEPS),
  };
}

function normalizeCamera(x: unknown): CameraState {
  const c = recordOrEmpty(x);
  const d = DEFAULT_SCENE.camera;
  return {
    yaw: wrappedAngle(c.yaw, d.yaw),
    pitch: gridNumber(c.pitch, d.pitch, CAMERA_PITCH_MIN, CAMERA_PITCH_MAX, ANGLE_STEPS),
    distance: gridNumber(c.distance, d.distance, CAMERA_DISTANCE_MIN, CAMERA_DISTANCE_MAX, UNIT_STEPS),
    fov: gridNumber(c.fov, d.fov, CAMERA_FOV_MIN, CAMERA_FOV_MAX, FOV_STEPS),
  };
}

function normalizeUnchecked(input: unknown): Scene {
  const s = recordOrEmpty(input);
  return {
    v: SCENE_VERSION,
    terrain: normalizeTerrain(s.terrain),
    sky: normalizeSky(s.sky),
    material: { id: memberOf(recordOrEmpty(s.material).id, MATERIAL_IDS, DEFAULT_SCENE.material.id) },
    water: normalizeWater(s.water),
    camera: normalizeCamera(s.camera),
  };
}

/**
 * Returns a valid, freshly built Scene for any input. Never throws: an input that throws
 * while being read (a hostile getter or proxy) yields a copy of DEFAULT_SCENE.
 */
export function normalizeScene(input: unknown): Scene {
  try {
    return normalizeUnchecked(input);
  } catch {
    return normalizeUnchecked(undefined);
  }
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  const ra = a as UnknownRecord;
  const rb = b as UnknownRecord;
  const keys = Object.keys(ra);
  if (keys.length !== Object.keys(rb).length) return false;
  for (const k of keys) {
    if (!Object.prototype.hasOwnProperty.call(rb, k) || !deepEqual(ra[k], rb[k])) return false;
  }
  return true;
}

/** Structural deep equality. Shared sub-objects short-circuit, so comparing related scenes is cheap. */
export function scenesEqual(a: Scene, b: Scene): boolean {
  return deepEqual(a, b);
}
