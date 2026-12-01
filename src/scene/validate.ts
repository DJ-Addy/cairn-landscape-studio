/**
 * Scene validation. normalizeScene turns anything (a decoded share link, a hand-edited
 * object, garbage) into a valid Scene: it never throws, fills gaps from DEFAULT_SCENE,
 * clamps ranges and snaps values onto a coarse grid.
 *
 * The grid keeps share links short and makes normalization idempotent, which is what lets
 * the link round-trip be an exact equality: normalizeScene(normalizeScene(x)) deep-equals
 * normalizeScene(x) for every x.
 */
import { strokeWork } from '../terrain/brush';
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
  CLOUD_ALTITUDE_MAX,
  CLOUD_ALTITUDE_MIN,
  CLOUD_COVERAGE_MAX,
  CLOUD_COVERAGE_MIN,
  FOG_DENSITY_MAX,
  FOG_DENSITY_MIN,
  FOG_HEIGHT_MAX,
  FOG_HEIGHT_MIN,
  HAZE_MAX,
  HAZE_MIN,
  HEIGHTMAP_SIZE,
  OBJECT_COUNT_MAX,
  OBJECT_LIFT_MAX,
  OBJECT_LIFT_MIN,
  OBJECT_SIZE_MAX,
  OBJECT_SIZE_MIN,
  SHAPE_EROSION_MAX,
  SHAPE_EROSION_MIN,
  SHAPE_ROUGHNESS_MAX,
  SHAPE_ROUGHNESS_MIN,
  SHAPE_TERRACE_STRENGTH_MAX,
  SHAPE_TERRACE_STRENGTH_MIN,
  SHAPE_TERRACES_MAX,
  SHAPE_TERRACES_MIN,
  SUN_ELEVATION_MAX,
  SUN_ELEVATION_MIN,
  WATER_LEVEL_MAX,
  WATER_LEVEL_MIN,
} from './constants';
import { DEFAULT_ATMOSPHERE, DEFAULT_OBJECT, DEFAULT_SCENE, DEFAULT_SHAPE } from './defaults';
import { clamp } from './math';
import {
  BRUSH_MODES,
  MATERIAL_IDS,
  OBJECT_KINDS,
  OBJECT_MATERIAL_IDS,
  SCENE_VERSION,
  SKY_PRESET_IDS,
  TERRAIN_PRESET_IDS,
  type AtmosphereState,
  type BrushMode,
  type BrushStroke,
  type CameraState,
  type Scene,
  type SceneObject,
  type SkyState,
  type TerrainShapeState,
  type TerrainState,
  type WaterState,
} from './types';

/**
 * Most dab centres (x, y pairs) a scene may carry across all strokes. This bounds the size of
 * a link and of the decoded JSON.
 */
export const MAX_STROKE_POINTS = 60_000;

/**
 * Most replay work (strokeWork in src/terrain/brush.ts, in units of one raise texel update,
 * about 5 ns) a scene may carry across all strokes. Opening a link, undo and redo all replay
 * every stroke over the base terrain, so this bounds how long they can block the page: the
 * worst stroke list a link can carry replays in about 100 ms on a laptop CPU (measured for
 * every mode and radius; validate.test.ts times the costliest ones). Ordinary sculpting stays far
 * below it: a raise stroke across the whole map with a 16-texel brush costs about 64 000
 * units, and one with the largest smooth brush about a million.
 *
 * Past either cap the oldest strokes are dropped first, so the most recent sculpting survives.
 */
export const MAX_STROKE_WORK = 20_000_000;

/** Grid steps per unit for the quantized fields. */
const ANGLE_STEPS = 10; // 0.1 degree
const UNIT_STEPS = 1000; // haze, atmosphere, water level, camera distance, object u, v, lift, size: 0.001
const FOV_STEPS = 10; // 0.1 degree
const STRENGTH_STEPS = 100; // 0.01: brush strength, terrain shape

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

/**
 * The newest strokes that fit in both MAX_STROKE_POINTS and MAX_STROKE_WORK, oldest dropped
 * first. Returns the same array when everything fits. The strokes must be normalized.
 */
export function capStrokes(strokes: readonly BrushStroke[]): BrushStroke[] {
  let points = 0;
  let work = 0;
  for (let i = strokes.length - 1; i >= 0; i--) {
    points += strokes[i].points.length / 2;
    work += strokeWork(strokes[i]);
    if (points > MAX_STROKE_POINTS || work > MAX_STROKE_WORK) return strokes.slice(i + 1);
  }
  return strokes as BrushStroke[];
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
    // Last, so seed, preset and strokes keep their link byte order (and a default shape is left out).
    shape: normalizeShape(t.shape),
  };
}

/**
 * The terrain shape from anything: each missing or non-finite field falls back to DEFAULT_SHAPE,
 * then every field is clamped to its range, roughness, erosion and Flatten snapped to 0.01 and
 * terraces rounded to an integer, never -0. Exported for the app's Shape edits (withShape), so
 * the in-memory scene is always on the link grid. Always a fresh object.
 */
export function normalizeShape(x: unknown): TerrainShapeState {
  const s = recordOrEmpty(x);
  const d = DEFAULT_SHAPE;
  return {
    roughness: gridNumber(s.roughness, d.roughness, SHAPE_ROUGHNESS_MIN, SHAPE_ROUGHNESS_MAX, STRENGTH_STEPS),
    erosion: gridNumber(s.erosion, d.erosion, SHAPE_EROSION_MIN, SHAPE_EROSION_MAX, STRENGTH_STEPS),
    terraces: isFiniteNumber(s.terraces)
      ? noNegZero(clamp(Math.round(s.terraces), SHAPE_TERRACES_MIN, SHAPE_TERRACES_MAX))
      : d.terraces,
    terraceStrength: gridNumber(
      s.terraceStrength,
      d.terraceStrength,
      SHAPE_TERRACE_STRENGTH_MIN,
      SHAPE_TERRACE_STRENGTH_MAX,
      STRENGTH_STEPS,
    ),
  };
}

/** True when a shape is DEFAULT_SHAPE field for field (the share link then leaves it out). */
export function isDefaultShape(s: TerrainShapeState): boolean {
  const d = DEFAULT_SHAPE;
  return (
    s.roughness === d.roughness &&
    s.erosion === d.erosion &&
    s.terraces === d.terraces &&
    s.terraceStrength === d.terraceStrength
  );
}

/** Missing or unreadable values fall back to DEFAULT_ATMOSPHERE, one field at a time. */
function normalizeAtmosphere(x: unknown): AtmosphereState {
  const a = recordOrEmpty(x);
  const clouds = recordOrEmpty(a.clouds);
  const fog = recordOrEmpty(a.fog);
  const d = DEFAULT_ATMOSPHERE;
  return {
    clouds: {
      coverage: gridNumber(clouds.coverage, d.clouds.coverage, CLOUD_COVERAGE_MIN, CLOUD_COVERAGE_MAX, UNIT_STEPS),
      altitude: gridNumber(clouds.altitude, d.clouds.altitude, CLOUD_ALTITUDE_MIN, CLOUD_ALTITUDE_MAX, UNIT_STEPS),
    },
    fog: {
      density: gridNumber(fog.density, d.fog.density, FOG_DENSITY_MIN, FOG_DENSITY_MAX, UNIT_STEPS),
      height: gridNumber(fog.height, d.fog.height, FOG_HEIGHT_MIN, FOG_HEIGHT_MAX, UNIT_STEPS),
    },
  };
}

/** True when an atmosphere is the neutral default (the share link then leaves it out). */
export function isDefaultAtmosphere(a: AtmosphereState): boolean {
  const d = DEFAULT_ATMOSPHERE;
  return (
    a.clouds.coverage === d.clouds.coverage &&
    a.clouds.altitude === d.clouds.altitude &&
    a.fog.density === d.fog.density &&
    a.fog.height === d.fog.height
  );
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
    atmosphere: normalizeAtmosphere(s.atmosphere),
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

/**
 * One placed object from anything: null for a value that is not a plain object; otherwise
 * exactly the seven keys in link order, each read on its own (an unknown kind or material, or
 * a missing or non-finite number, falls back to DEFAULT_OBJECT's), clamped and snapped to the
 * link grid, with any other key dropped. The app's object edits go through here too, so an
 * edit lands on the grid and a link reopens exactly what is on screen.
 */
export function normalizeObject(x: unknown): SceneObject | null {
  if (!isRecord(x)) return null;
  const d = DEFAULT_OBJECT;
  return {
    kind: memberOf(x.kind, OBJECT_KINDS, d.kind),
    material: memberOf(x.material, OBJECT_MATERIAL_IDS, d.material),
    u: gridNumber(x.u, d.u, 0, 1, UNIT_STEPS),
    v: gridNumber(x.v, d.v, 0, 1, UNIT_STEPS),
    lift: gridNumber(x.lift, d.lift, OBJECT_LIFT_MIN, OBJECT_LIFT_MAX, UNIT_STEPS),
    size: gridNumber(x.size, d.size, OBJECT_SIZE_MIN, OBJECT_SIZE_MAX, UNIT_STEPS),
    yaw: wrappedAngle(x.yaw, d.yaw),
  };
}

/**
 * The objects of a scene: [] unless the value is an array; elements that are not plain objects
 * are skipped, and the walk stops after OBJECT_COUNT_MAX objects, so a hostile link with a huge
 * array costs one short pass and keeps its first valid objects in order.
 */
function normalizeObjects(x: unknown): SceneObject[] {
  if (!Array.isArray(x)) return [];
  const out: SceneObject[] = [];
  for (let i = 0; i < x.length && out.length < OBJECT_COUNT_MAX; i++) {
    const obj = normalizeObject(x[i]);
    if (obj) out.push(obj);
  }
  return out;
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
    // Last, so a link's JSON carries the objects at its end (and leaves them out while empty).
    objects: normalizeObjects(s.objects),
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
