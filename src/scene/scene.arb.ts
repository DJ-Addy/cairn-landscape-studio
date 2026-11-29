/**
 * fast-check arbitraries for scene tests. Test-only: app code must never import this file.
 *
 * arbRawScene: anything a hostile or broken link could decode to (wrong types, out-of-range
 *   and non-finite numbers, missing fields, malformed strokes).
 * arbScene: valid, normalized scenes built from plausible raw input, strokes included.
 * sceneProblems: the invariant checker the tests assert with.
 */
import fc from 'fast-check';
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
  SUN_ELEVATION_MAX,
  SUN_ELEVATION_MIN,
  WATER_LEVEL_MAX,
  WATER_LEVEL_MIN,
} from './constants';
import { BRUSH_MODES, MATERIAL_IDS, SKY_PRESET_IDS, TERRAIN_PRESET_IDS, type Scene } from './types';
import { strokeWork } from '../terrain/brush';
import { DEFAULT_ATMOSPHERE } from './defaults';
import { MAX_STROKE_POINTS, MAX_STROKE_WORK, normalizeScene } from './validate';

/** Values of the wrong kind for any field. */
const wildValue: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom(undefined, null, true, false, '', 'peaks', 'NaN', NaN, Infinity, -Infinity, -0, 1e308, -1e308),
  fc.string({ maxLength: 8 }),
  fc.double(),
  fc.integer(),
  fc.array(fc.anything({ maxDepth: 1 }), { maxLength: 3 }),
  fc.object({ maxDepth: 1 }),
);

/** Usually the given arbitrary, sometimes a wild value. */
const loose = <T>(arb: fc.Arbitrary<T>): fc.Arbitrary<unknown> =>
  fc.oneof({ arbitrary: arb, weight: 4 }, { arbitrary: wildValue, weight: 1 });

const anyDouble = fc.double();
const nearDouble = (min: number, max: number): fc.Arbitrary<number> =>
  fc.oneof(fc.double({ min, max, noNaN: true }), fc.integer({ min: Math.ceil(min), max: Math.floor(max) }));

/** Angles that stress wrapping and the 0.1 degree grid near 0 and 360. */
const trickyAngle = fc.constantFrom(-0, -0.04, -0.05, -0.06, 0.05, 359.94, 359.95, 359.96, 359.99, 360, 360.04, 719.95, -359.96, -720);
const angle = fc.oneof(nearDouble(-1000, 1000), trickyAngle);

const rawStroke = fc.record(
  {
    mode: loose(fc.constantFrom(...BRUSH_MODES)),
    radius: loose(fc.oneof(nearDouble(-10, 80), anyDouble)),
    strength: loose(fc.oneof(nearDouble(-0.5, 1.5), anyDouble)),
    points: loose(fc.array(fc.oneof(nearDouble(-40, 300), wildValue), { maxLength: 33 })),
  },
  { requiredKeys: [] },
);

/** An atmosphere value: mostly near its range, sometimes far outside it or not finite. */
const rawUnit = loose(fc.oneof(nearDouble(-0.5, 1.5), anyDouble));

/** Wild atmosphere blocks: any sub-field missing, of the wrong type or out of range. */
const rawAtmosphere = fc.record(
  {
    clouds: loose(fc.record({ coverage: rawUnit, altitude: rawUnit }, { requiredKeys: [] })),
    fog: loose(fc.record({ density: rawUnit, height: rawUnit }, { requiredKeys: [] })),
  },
  { requiredKeys: [] },
);

/** Wild scenes: missing fields, wrong types, out-of-range values, malformed strokes. */
export const arbRawScene: fc.Arbitrary<unknown> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record(
      {
        v: loose(fc.constantFrom(1, 2, 0)),
        terrain: loose(
          fc.record(
            {
              seed: loose(fc.oneof(fc.integer({ min: -(2 ** 33), max: 2 ** 33 }), anyDouble)),
              preset: loose(fc.constantFrom(...TERRAIN_PRESET_IDS, 'volcano')),
              strokes: loose(fc.array(fc.oneof(rawStroke, wildValue), { maxLength: 5 })),
            },
            { requiredKeys: [] },
          ),
        ),
        sky: loose(
          fc.record(
            {
              preset: loose(fc.constantFrom(...SKY_PRESET_IDS, 'aurora')),
              sun: loose(fc.record({ azimuth: loose(fc.oneof(angle, anyDouble)), elevation: loose(anyDouble) }, { requiredKeys: [] })),
              haze: loose(fc.oneof(nearDouble(-1, 2), anyDouble)),
              atmosphere: loose(rawAtmosphere),
            },
            { requiredKeys: [] },
          ),
        ),
        material: loose(fc.record({ id: loose(fc.constantFrom(...MATERIAL_IDS, 'marble')) }, { requiredKeys: [] })),
        water: loose(fc.record({ enabled: loose(fc.boolean()), level: loose(fc.oneof(nearDouble(-1, 2), anyDouble)) }, { requiredKeys: [] })),
        camera: loose(
          fc.record(
            {
              yaw: loose(fc.oneof(angle, anyDouble)),
              pitch: loose(fc.oneof(nearDouble(-100, 200), anyDouble)),
              distance: loose(fc.oneof(nearDouble(-1, 10), anyDouble)),
              fov: loose(fc.oneof(nearDouble(0, 200), anyDouble)),
            },
            { requiredKeys: [] },
          ),
        ),
      },
      { requiredKeys: [] },
    ),
  },
  { weight: 1, arbitrary: wildValue },
);

const plausibleStroke = fc.record({
  mode: fc.constantFrom(...BRUSH_MODES),
  radius: nearDouble(0, 60),
  strength: nearDouble(0, 1.2),
  points: fc.array(fc.integer({ min: -5, max: 260 }), { minLength: 1, maxLength: 64 }),
});

/** Values a slider can reach, plus a little either side of the range. */
const plausibleUnit = nearDouble(-0.1, 1.1);

/**
 * Plausible atmospheres: absent (an older link), the neutral default (left out of the link),
 * or set, with each field sometimes at its default so mixed blocks are covered too.
 */
const plausibleAtmosphere = fc.oneof(
  { weight: 1, arbitrary: fc.constant(undefined) },
  { weight: 1, arbitrary: fc.constant(DEFAULT_ATMOSPHERE) },
  {
    weight: 4,
    arbitrary: fc.record({
      clouds: fc.record({
        coverage: fc.oneof(plausibleUnit, fc.constant(DEFAULT_ATMOSPHERE.clouds.coverage)),
        altitude: fc.oneof(plausibleUnit, fc.constant(DEFAULT_ATMOSPHERE.clouds.altitude)),
      }),
      fog: fc.record({
        density: fc.oneof(plausibleUnit, fc.constant(DEFAULT_ATMOSPHERE.fog.density)),
        height: fc.oneof(plausibleUnit, fc.constant(DEFAULT_ATMOSPHERE.fog.height)),
      }),
    }),
  },
);

/** Plausible raw scenes: every field present, mostly in range, some values just outside. */
const plausibleRawScene = fc.record({
  v: fc.constant(1),
  terrain: fc.record({
    seed: fc.oneof(fc.integer({ min: 0, max: 0xffffffff }), fc.double({ min: -1e10, max: 1e10, noNaN: true })),
    preset: fc.constantFrom(...TERRAIN_PRESET_IDS),
    strokes: fc.array(plausibleStroke, { maxLength: 6 }),
  }),
  sky: fc.record({
    preset: fc.constantFrom(...SKY_PRESET_IDS),
    sun: fc.record({ azimuth: angle, elevation: nearDouble(-10, 95) }),
    haze: nearDouble(-0.1, 1.1),
    atmosphere: plausibleAtmosphere,
  }),
  material: fc.record({ id: fc.constantFrom(...MATERIAL_IDS) }),
  water: fc.record({ enabled: fc.boolean(), level: nearDouble(-0.1, 1.1) }),
  camera: fc.record({
    yaw: angle,
    pitch: nearDouble(0, 90),
    distance: nearDouble(0.5, 7),
    fov: nearDouble(20, 80),
  }),
});

/** Valid, normalized scenes, including sculpted ones. */
export const arbScene: fc.Arbitrary<Scene> = plausibleRawScene.map((raw) => normalizeScene(raw));

const onGrid = (x: number, steps: number): boolean => Math.round(x * steps) / steps === x;

/**
 * Every way a scene can fail the normalized-scene invariants, as readable messages
 * (an empty list means valid). Checks types, ranges, the quantization grid and -0.
 */
export function sceneProblems(s: Scene): string[] {
  const problems: string[] = [];
  const check = (ok: boolean, what: string): void => {
    if (!ok) problems.push(what);
  };
  const num = (x: unknown, lo: number, hi: number, steps: number, what: string): void => {
    const ok = typeof x === 'number' && Number.isFinite(x) && !Object.is(x, -0) && x >= lo && x <= hi && onGrid(x, steps);
    check(ok, `${what} = ${String(x)}`);
  };
  check(s.v === 1, 'v');
  const keys = (o: object): string => Object.keys(o).sort().join(',');
  check(keys(s) === 'camera,material,sky,terrain,v,water', `scene keys ${keys(s)}`);

  const t = s.terrain;
  check(Number.isInteger(t.seed) && t.seed >= 0 && t.seed <= 0xffffffff && !Object.is(t.seed, -0), `seed = ${t.seed}`);
  check(TERRAIN_PRESET_IDS.includes(t.preset), `terrain preset ${t.preset}`);
  check(Array.isArray(t.strokes), 'strokes not an array');
  let total = 0;
  let work = 0;
  t.strokes.forEach((k, i) => {
    check(keys(k) === 'mode,points,radius,strength', `stroke ${i} keys ${keys(k)}`);
    check(BRUSH_MODES.includes(k.mode), `stroke ${i} mode ${k.mode}`);
    num(k.radius, BRUSH_RADIUS_MIN, BRUSH_RADIUS_MAX, 1, `stroke ${i} radius`);
    num(k.strength, BRUSH_STRENGTH_MIN, BRUSH_STRENGTH_MAX, 100, `stroke ${i} strength`);
    check(Array.isArray(k.points) && k.points.length > 0 && k.points.length % 2 === 0, `stroke ${i} points length`);
    k.points.forEach((p, j) => num(p, 0, HEIGHTMAP_SIZE - 1, 1, `stroke ${i} point ${j}`));
    total += k.points.length / 2;
    work += strokeWork(k);
  });
  check(total <= MAX_STROKE_POINTS, `total stroke points ${total}`);
  check(work <= MAX_STROKE_WORK, `total stroke work ${work}`);

  check(SKY_PRESET_IDS.includes(s.sky.preset), `sky preset ${s.sky.preset}`);
  num(s.sky.sun.azimuth, 0, 359.9, 10, 'sun azimuth');
  num(s.sky.sun.elevation, SUN_ELEVATION_MIN, SUN_ELEVATION_MAX, 10, 'sun elevation');
  num(s.sky.haze, HAZE_MIN, HAZE_MAX, 1000, 'haze');
  check(keys(s.sky) === 'atmosphere,haze,preset,sun', `sky keys ${keys(s.sky)}`);
  const atm = s.sky.atmosphere;
  if (typeof atm === 'object' && atm !== null) {
    check(keys(atm) === 'clouds,fog', `atmosphere keys ${keys(atm)}`);
    check(keys(atm.clouds ?? {}) === 'altitude,coverage', 'cloud keys');
    check(keys(atm.fog ?? {}) === 'density,height', 'fog keys');
    num(atm.clouds?.coverage, CLOUD_COVERAGE_MIN, CLOUD_COVERAGE_MAX, 1000, 'cloud coverage');
    num(atm.clouds?.altitude, CLOUD_ALTITUDE_MIN, CLOUD_ALTITUDE_MAX, 1000, 'cloud altitude');
    num(atm.fog?.density, FOG_DENSITY_MIN, FOG_DENSITY_MAX, 1000, 'fog density');
    num(atm.fog?.height, FOG_HEIGHT_MIN, FOG_HEIGHT_MAX, 1000, 'fog height');
  } else {
    check(false, 'atmosphere missing');
  }
  check(MATERIAL_IDS.includes(s.material.id), `material ${s.material.id}`);
  check(typeof s.water.enabled === 'boolean', 'water enabled');
  num(s.water.level, WATER_LEVEL_MIN, WATER_LEVEL_MAX, 1000, 'water level');
  num(s.camera.yaw, 0, 359.9, 10, 'camera yaw');
  num(s.camera.pitch, CAMERA_PITCH_MIN, CAMERA_PITCH_MAX, 10, 'camera pitch');
  num(s.camera.distance, CAMERA_DISTANCE_MIN, CAMERA_DISTANCE_MAX, 1000, 'camera distance');
  num(s.camera.fov, CAMERA_FOV_MIN, CAMERA_FOV_MAX, 10, 'camera fov');
  return problems;
}
