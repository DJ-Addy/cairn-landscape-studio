import { timingLimit } from '../testTiming';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ATMOSPHERE, DEFAULT_OBJECT, DEFAULT_SCENE, DEFAULT_SHAPE } from './defaults';
import { arbRawScene, arbScene, sceneProblems } from './scene.arb';
import {
  CLOUD_ALTITUDE_MAX,
  CLOUD_ALTITUDE_MIN,
  CLOUD_COVERAGE_MAX,
  CLOUD_COVERAGE_MIN,
  FOG_DENSITY_MAX,
  FOG_DENSITY_MIN,
  FOG_HEIGHT_MAX,
  FOG_HEIGHT_MIN,
  OBJECT_COUNT_MAX,
  OBJECT_LIFT_MAX,
  OBJECT_LIFT_MIN,
  OBJECT_SIZE_MAX,
  OBJECT_SIZE_MIN,
  WATER_LEVEL_MAX,
  WATER_LEVEL_MIN,
} from './constants';
import { buildHeightmap, generateBase, strokeWork } from '../terrain';
import type { BrushMode, BrushStroke, Scene, SceneObject } from './types';
import {
  MAX_STROKE_POINTS,
  MAX_STROKE_WORK,
  capStrokes,
  isDefaultShape,
  normalizeObject,
  normalizeScene,
  normalizeShape,
  scenesEqual,
} from './validate';

/** fc.anything at its wildest: null prototypes, sparse arrays, boxed values, maps, typed arrays… */
const anythingWild = fc.anything({
  maxDepth: 4,
  withBigInt: true,
  withBoxedValues: true,
  withDate: true,
  withMap: true,
  withSet: true,
  withNullPrototype: true,
  withObjectString: true,
  withSparseArray: true,
  withTypedArray: true,
});

const anyInput = fc.oneof(anythingWild, arbRawScene);

/** A raw scene with one field replaced: normalizeScene({...defaults, [path]: value}). */
function withField(path: string, value: unknown): Scene {
  const raw = JSON.parse(JSON.stringify(DEFAULT_SCENE)) as Record<string, Record<string, unknown>>;
  const keys = path.split('.');
  let target: Record<string, unknown> = raw;
  for (const k of keys.slice(0, -1)) target = target[k] as Record<string, unknown>;
  target[keys[keys.length - 1]] = value;
  return normalizeScene(raw);
}

const stroke = (points: number[], extra: Partial<BrushStroke> = {}): BrushStroke => ({
  mode: 'raise',
  radius: 10,
  strength: 0.5,
  points,
  ...extra,
});

/** Splits a flat point list into strokes of `size` dabs. */
function chunk(points: number[], size: number, mode: BrushMode, radius: number): BrushStroke[] {
  const out: BrushStroke[] = [];
  for (let i = 0; i < points.length; i += size * 2) out.push(stroke(points.slice(i, i + size * 2), { mode, radius }));
  return out;
}

describe('normalizeScene', () => {
  it('never throws, whatever the input', () => {
    fc.assert(
      fc.property(anyInput, (input) => {
        normalizeScene(input);
      }),
      { numRuns: 2000 },
    );
  });

  it('always returns a scene with every field in range and on the grid', () => {
    fc.assert(
      fc.property(anyInput, (input) => {
        expect(sceneProblems(normalizeScene(input))).toEqual([]);
      }),
      { numRuns: 2000 },
    );
  });

  it('is idempotent', () => {
    fc.assert(
      fc.property(anyInput, (input) => {
        const once = normalizeScene(input);
        expect(normalizeScene(once)).toEqual(once);
      }),
      { numRuns: 2000 },
    );
  });

  it('returns JSON-safe scenes (JSON round-trip is exact)', () => {
    fc.assert(
      fc.property(anyInput, (input) => {
        const s = normalizeScene(input);
        expect(JSON.parse(JSON.stringify(s))).toEqual(s);
      }),
      { numRuns: 500 },
    );
  });

  it('keeps arbScene values valid (the arbitrary itself is sound)', () => {
    fc.assert(
      fc.property(arbScene, (s) => {
        expect(sceneProblems(s)).toEqual([]);
      }),
      { numRuns: 500 },
    );
  });

  it('accepts DEFAULT_SCENE unchanged, and DEFAULT_SCENE is frozen', () => {
    expect(sceneProblems(DEFAULT_SCENE)).toEqual([]);
    expect(normalizeScene(DEFAULT_SCENE)).toEqual(DEFAULT_SCENE);
    expect(Object.isFrozen(DEFAULT_SCENE)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SCENE.camera)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SCENE.terrain.strokes)).toBe(true);
  });

  it('returns fresh objects that do not alias DEFAULT_SCENE', () => {
    const s = normalizeScene(undefined);
    expect(s).toEqual(DEFAULT_SCENE);
    expect(s).not.toBe(DEFAULT_SCENE);
    expect(s.terrain.strokes).not.toBe(DEFAULT_SCENE.terrain.strokes);
    expect(Object.isFrozen(s)).toBe(false);
  });

  it('falls back to defaults for non-objects', () => {
    for (const input of [undefined, null, 42, 'scene', true, [], [1, 2], () => 1]) {
      expect(normalizeScene(input)).toEqual(DEFAULT_SCENE);
    }
  });

  it('fills missing fields one by one, keeping the valid ones', () => {
    const s = normalizeScene({ sky: { preset: 'dusk', sun: { elevation: 12 } }, water: { enabled: false } });
    expect(s.sky.preset).toBe('dusk');
    expect(s.sky.sun).toEqual({ azimuth: DEFAULT_SCENE.sky.sun.azimuth, elevation: 12 });
    expect(s.sky.haze).toBe(DEFAULT_SCENE.sky.haze);
    expect(s.water).toEqual({ enabled: false, level: DEFAULT_SCENE.water.level });
    expect(s.terrain).toEqual(DEFAULT_SCENE.terrain);
    expect(s.camera).toEqual(DEFAULT_SCENE.camera);
  });

  it('rejects unknown ids and wrong types', () => {
    expect(withField('terrain.preset', 'volcano').terrain.preset).toBe(DEFAULT_SCENE.terrain.preset);
    expect(withField('sky.preset', 'CLEAR').sky.preset).toBe(DEFAULT_SCENE.sky.preset);
    expect(withField('material.id', 'toString').material.id).toBe(DEFAULT_SCENE.material.id);
    expect(withField('water.enabled', 'false').water.enabled).toBe(DEFAULT_SCENE.water.enabled);
    expect(withField('sky.haze', '0.5').sky.haze).toBe(DEFAULT_SCENE.sky.haze);
    expect(withField('camera.fov', null).camera.fov).toBe(DEFAULT_SCENE.camera.fov);
  });

  it('rejects NaN and Infinity, falling back to defaults', () => {
    expect(withField('sky.haze', NaN).sky.haze).toBe(DEFAULT_SCENE.sky.haze);
    expect(withField('camera.yaw', Infinity).camera.yaw).toBe(DEFAULT_SCENE.camera.yaw);
    expect(withField('sky.sun.azimuth', -Infinity).sky.sun.azimuth).toBe(DEFAULT_SCENE.sky.sun.azimuth);
    expect(withField('terrain.seed', NaN).terrain.seed).toBe(DEFAULT_SCENE.terrain.seed);
  });

  it('wraps azimuth and yaw into [0, 360) on a 0.1 degree grid', () => {
    const cases: [number, number][] = [
      [-30, 330],
      [725, 5],
      [360, 0],
      [359.96, 0],
      [359.94, 359.9],
      [-0.01, 0],
      [-0, 0],
      [0.06, 0.1],
      [-359.96, 0],
      [1e300, normalizeScene({ camera: { yaw: 1e300 } }).camera.yaw],
    ];
    for (const [input, expected] of cases) {
      const az = withField('sky.sun.azimuth', input).sky.sun.azimuth;
      const yaw = withField('camera.yaw', input).camera.yaw;
      expect(az).toBe(expected);
      expect(yaw).toBe(expected);
      expect(Object.is(az, -0)).toBe(false);
      expect(az >= 0 && az < 360).toBe(true);
    }
  });

  it('clamps and quantizes the ranged numbers', () => {
    expect(withField('sky.sun.elevation', 120).sky.sun.elevation).toBe(89);
    expect(withField('sky.sun.elevation', -50).sky.sun.elevation).toBe(-4);
    expect(withField('sky.sun.elevation', 33.333).sky.sun.elevation).toBe(33.3);
    expect(withField('sky.haze', 1.7).sky.haze).toBe(1);
    expect(withField('sky.haze', -0.0001).sky.haze).toBe(0);
    expect(Object.is(withField('sky.haze', -0.0001).sky.haze, -0)).toBe(false);
    expect(withField('sky.haze', 0.12345).sky.haze).toBe(0.123);
    expect(withField('water.level', 0.31234).water.level).toBe(0.312);
    expect(withField('water.level', 0).water.level).toBe(WATER_LEVEL_MIN);
    expect(withField('water.level', 0.0006).water.level).toBe(WATER_LEVEL_MIN);
    expect(withField('water.level', 1).water.level).toBe(WATER_LEVEL_MAX);
    expect(withField('water.level', 0.95).water.level).toBe(WATER_LEVEL_MAX);
    expect(withField('camera.distance', 0).camera.distance).toBe(1.1);
    expect(withField('camera.distance', 99).camera.distance).toBe(6);
    expect(withField('camera.distance', 2.34567).camera.distance).toBe(2.346);
    expect(withField('camera.pitch', 0).camera.pitch).toBe(3);
    expect(withField('camera.pitch', 90).camera.pitch).toBe(85);
    expect(withField('camera.fov', 200).camera.fov).toBe(75);
    expect(withField('camera.fov', 42.04).camera.fov).toBe(42);
  });

  it('turns seeds into uint32 integers', () => {
    expect(withField('terrain.seed', -1).terrain.seed).toBe(4294967295);
    expect(withField('terrain.seed', 3.7).terrain.seed).toBe(3);
    expect(withField('terrain.seed', 2 ** 32 + 5).terrain.seed).toBe(5);
    expect(withField('terrain.seed', -0).terrain.seed).toBe(0);
    expect(Object.is(withField('terrain.seed', -0).terrain.seed, -0)).toBe(false);
    expect(withField('terrain.seed', '42').terrain.seed).toBe(DEFAULT_SCENE.terrain.seed);
  });

  it('quantizes strokes and drops malformed ones', () => {
    const s = withField('terrain.strokes', [
      stroke([1.4, 2.6, -3, 300, 7]), // odd count: the dangling 7 goes
      { ...stroke([5, 5]), mode: 'flatten' }, // unknown mode
      { ...stroke([5, 5]), points: 'nope' }, // points not an array
      stroke([5, NaN]), // non-finite point
      stroke([5, '6' as unknown as number]), // string point
      stroke([]), // nothing to apply
      stroke([9]), // only a dangling x
      { mode: 'lower', radius: 10, points: [1, 1] }, // missing strength
      null,
      'stroke',
      stroke([10, 20], { mode: 'smooth', radius: 0.4, strength: 0.456 }),
      stroke([10, 20], { mode: 'lower', radius: 999, strength: -3 }),
      stroke([-0.2, 0], { radius: 12.5, strength: 1.234 }),
    ]);
    expect(s.terrain.strokes).toEqual([
      { mode: 'raise', radius: 10, strength: 0.5, points: [1, 3, 0, 255] },
      { mode: 'smooth', radius: 2, strength: 0.46, points: [10, 20] },
      { mode: 'lower', radius: 48, strength: 0.01, points: [10, 20] },
      { mode: 'raise', radius: 13, strength: 1, points: [0, 0] },
    ]);
    expect(Object.is(s.terrain.strokes[3].points[0], -0)).toBe(false);
  });

  it('drops unknown extra keys', () => {
    const s = normalizeScene({
      ...DEFAULT_SCENE,
      extra: 1,
      sky: { ...DEFAULT_SCENE.sky, junk: true },
      terrain: { ...DEFAULT_SCENE.terrain, strokes: [{ ...stroke([1, 2]), color: 'red' }] },
    });
    expect(sceneProblems(s)).toEqual([]);
    expect(Object.keys(s.sky).sort()).toEqual(['atmosphere', 'haze', 'preset', 'sun']);
    const shaped = normalizeScene({ terrain: { ...DEFAULT_SCENE.terrain, junk: 1, shape: { ...DEFAULT_SHAPE, terraces: 4, wobble: 2 } } });
    expect(Object.keys(shaped.terrain)).toEqual(['seed', 'preset', 'strokes', 'shape']);
    expect(Object.keys(shaped.terrain.shape)).toEqual(['roughness', 'erosion', 'terraces', 'terraceStrength']);
  });

  it(`caps total stroke points at ${MAX_STROKE_POINTS}, dropping the oldest strokes first`, () => {
    const perStroke = 10_000; // dab centres per stroke
    const strokes = Array.from({ length: 7 }, (_, i) =>
      stroke(
        Array.from({ length: perStroke * 2 }, (_, j) => (i * 31 + j) % 256),
        { radius: 2 + i },
      ),
    );
    const s = withField('terrain.strokes', strokes);
    const total = s.terrain.strokes.reduce((n, k) => n + k.points.length / 2, 0);
    expect(total).toBe(60_000);
    expect(s.terrain.strokes.map((k) => k.radius)).toEqual([3, 4, 5, 6, 7, 8]);

    const overflowing = withField('terrain.strokes', [...strokes, stroke([1, 1], { radius: 40 })]);
    expect(overflowing.terrain.strokes.map((k) => k.radius)).toEqual([4, 5, 6, 7, 8, 40]);
    expect(normalizeScene(overflowing)).toEqual(overflowing);

    const single = withField('terrain.strokes', [stroke(new Array(2 * MAX_STROKE_POINTS + 2).fill(3))]);
    expect(single.terrain.strokes).toEqual([]);
  });

  it(`caps total replay work at ${MAX_STROKE_WORK} units, dropping the oldest strokes first`, () => {
    // Smooth dabs with the largest brush are the costliest per point.
    const big = (n: number, radius = 48): BrushStroke =>
      stroke(Array.from({ length: n * 2 }, (_, j) => 40 + (j % 170)), { mode: 'smooth', radius });
    const strokes = [big(100, 47), ...Array.from({ length: 6 }, () => big(100))];
    const s = withField('terrain.strokes', strokes);
    const work = s.terrain.strokes.reduce((n, k) => n + strokeWork(k), 0);
    expect(work).toBeLessThanOrEqual(MAX_STROKE_WORK);
    expect(s.terrain.strokes.length).toBeLessThan(strokes.length);
    // The newest strokes survive; the radius-47 stroke at the start is the first to go.
    expect(s.terrain.strokes.every((k) => k.radius === 48)).toBe(true);
    expect(normalizeScene(s)).toEqual(s);

    // Strokes that fit are kept as they are (same array).
    const light = [stroke([1, 2, 3, 4]), stroke([5, 6])];
    expect(capStrokes(light)).toBe(light);
    // One stroke over the budget on its own is dropped.
    expect(withField('terrain.strokes', [big(MAX_STROKE_WORK / 40_000 + 1)]).terrain.strokes).toEqual([]);
  });

  it('bounds the replay of the costliest stroke list a link can carry', () => {
    // A crafted 60 000-dab link used to replay for 10 s. Now every brush mode and radius,
    // packed up to the caps, replays in about 100 ms; the bound here leaves room for slow CI.
    buildHeightmap({ seed: 1234, preset: 'peaks', strokes: [], shape: DEFAULT_SHAPE }); // warm the base cache and the JIT
    const timings: string[] = [];
    let worst = 0;
    for (const [mode, radius] of [['smooth', 48], ['smooth', 8], ['smooth', 4], ['raise', 16], ['lower', 48], ['raise', 8]] as const) {
      // 60 000 dabs, all clear of the map edge so none is clipped, in strokes of 100.
      const points = Array.from({ length: 2 * MAX_STROKE_POINTS }, (_, j) => 30 + ((j * 37) % 196));
      const s = withField('terrain.strokes', chunk(points, 100, mode, radius));
      expect(s.terrain.strokes.reduce((n, k) => n + strokeWork(k), 0)).toBeLessThanOrEqual(MAX_STROKE_WORK);
      const t0 = performance.now();
      buildHeightmap(s.terrain);
      const ms = performance.now() - t0;
      worst = Math.max(worst, ms);
      timings.push(`${mode} r${radius}: ${s.terrain.strokes.length} strokes, ${ms.toFixed(0)} ms`);
    }
    const t0 = performance.now();
    generateBase(99, 'peaks');
    console.info(`[scene] worst-case stroke replay: ${timings.join('; ')}; base terrain ${(performance.now() - t0).toFixed(0)} ms`);
    expect(worst).toBeLessThan(timingLimit(400));
  });

  it('survives hostile getters and proxies', () => {
    const throwingGetter = {
      get terrain(): never {
        throw new Error('boom');
      },
    };
    const proxy = new Proxy(
      {},
      {
        get() {
          throw new Error('trap');
        },
        ownKeys() {
          throw new Error('trap');
        },
      },
    );
    expect(normalizeScene(throwingGetter)).toEqual(DEFAULT_SCENE);
    expect(normalizeScene(proxy)).toEqual(DEFAULT_SCENE);
    expect(normalizeScene({ terrain: { strokes: [proxy] } })).toEqual(DEFAULT_SCENE);
  });
});

/** Raw atmosphere input whose four fields may each be anything. */
const anyAtmosphereField = fc.oneof(
  fc.double(),
  fc.double({ min: -2, max: 3, noNaN: true }),
  fc.constantFrom(NaN, Infinity, -Infinity, -0, null, undefined, '0.5', true, [], {}),
);
const rawAtmosphere = fc.record(
  {
    clouds: fc.oneof(fc.record({ coverage: anyAtmosphereField, altitude: anyAtmosphereField }, { requiredKeys: [] }), anyAtmosphereField),
    fog: fc.oneof(fc.record({ density: anyAtmosphereField, height: anyAtmosphereField }, { requiredKeys: [] }), anyAtmosphereField),
  },
  { requiredKeys: [] },
);
const ATM_FIELDS = [
  ['clouds', 'coverage', CLOUD_COVERAGE_MIN, CLOUD_COVERAGE_MAX],
  ['clouds', 'altitude', CLOUD_ALTITUDE_MIN, CLOUD_ALTITUDE_MAX],
  ['fog', 'density', FOG_DENSITY_MIN, FOG_DENSITY_MAX],
  ['fog', 'height', FOG_HEIGHT_MIN, FOG_HEIGHT_MAX],
] as const;
/** Reads one atmosphere field of a normalized scene, by group and name. */
const atmField = (s: Scene, group: 'clouds' | 'fog', name: string): number =>
  (s.sky.atmosphere[group] as Record<string, number>)[name];

describe('normalizeScene: atmosphere', () => {
  it('AtmNorm-fill: an older scene without an atmosphere gets the neutral default', () => {
    expect(DEFAULT_SCENE.sky.atmosphere).toEqual(DEFAULT_ATMOSPHERE);
    expect(DEFAULT_ATMOSPHERE).toEqual({ clouds: { coverage: 0.5, altitude: 0.5 }, fog: { density: 0, height: 0.3 } });
    const { atmosphere: _dropped, ...oldSky } = DEFAULT_SCENE.sky;
    expect(normalizeScene({ ...DEFAULT_SCENE, sky: oldSky }).sky.atmosphere).toEqual(DEFAULT_ATMOSPHERE);
    expect(normalizeScene({ sky: { preset: 'storm' } }).sky.atmosphere).toEqual(DEFAULT_ATMOSPHERE);
    expect(normalizeScene(undefined).sky.atmosphere).not.toBe(DEFAULT_ATMOSPHERE);
  });

  it('AtmNorm-fill: fills each missing or unreadable field from the default, keeping the others', () => {
    const s = normalizeScene({ sky: { atmosphere: { clouds: { coverage: 0.8 }, fog: { height: 'high', density: 0.25 } } } });
    expect(s.sky.atmosphere).toEqual({ clouds: { coverage: 0.8, altitude: 0.5 }, fog: { density: 0.25, height: 0.3 } });
    expect(withField('sky.atmosphere', 'fog').sky.atmosphere).toEqual(DEFAULT_ATMOSPHERE);
    expect(withField('sky.atmosphere.clouds', [0.9, 0.1]).sky.atmosphere.clouds).toEqual(DEFAULT_ATMOSPHERE.clouds);
    expect(withField('sky.atmosphere.fog.density', NaN).sky.atmosphere.fog.density).toBe(0);
    expect(withField('sky.atmosphere.fog.density', Infinity).sky.atmosphere.fog.density).toBe(0);
    expect(withField('sky.atmosphere.clouds.altitude', null).sky.atmosphere.clouds.altitude).toBe(0.5);
  });

  it('AtmNorm-clamp: clamps each field into its range and snaps it to the 0.001 grid', () => {
    expect(withField('sky.atmosphere.clouds.coverage', 1.7).sky.atmosphere.clouds.coverage).toBe(1);
    expect(withField('sky.atmosphere.clouds.coverage', -3).sky.atmosphere.clouds.coverage).toBe(0);
    expect(withField('sky.atmosphere.clouds.altitude', 0.12345).sky.atmosphere.clouds.altitude).toBe(0.123);
    expect(withField('sky.atmosphere.fog.density', 9).sky.atmosphere.fog.density).toBe(1);
    expect(withField('sky.atmosphere.fog.height', -0.0001).sky.atmosphere.fog.height).toBe(0);
    expect(Object.is(withField('sky.atmosphere.fog.height', -0.0001).sky.atmosphere.fog.height, -0)).toBe(false);
    fc.assert(
      fc.property(rawAtmosphere, (atmosphere) => {
        const s = normalizeScene({ ...DEFAULT_SCENE, sky: { ...DEFAULT_SCENE.sky, atmosphere } });
        expect(sceneProblems(s)).toEqual([]);
        for (const [group, name, lo, hi] of ATM_FIELDS) {
          const raw = (atmosphere as Record<string, unknown>)[group];
          const v: unknown = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>)[name] : undefined;
          const got = atmField(s, group, name);
          if (typeof v === 'number' && Number.isFinite(v)) {
            expect(got).toBeCloseTo(Math.min(hi, Math.max(lo, v)), 3);
          } else {
            expect(got).toBe((DEFAULT_ATMOSPHERE[group] as Record<string, number>)[name]);
          }
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('AtmNorm-idempotent: normalizing twice gives the same atmosphere as once', () => {
    fc.assert(
      fc.property(fc.oneof(rawAtmosphere, anyAtmosphereField), (atmosphere) => {
        const once = normalizeScene({ sky: { atmosphere } });
        expect(normalizeScene(once).sky.atmosphere).toEqual(once.sky.atmosphere);
        expect(JSON.parse(JSON.stringify(once.sky.atmosphere))).toEqual(once.sky.atmosphere);
      }),
      { numRuns: 1000 },
    );
  });

  it('AtmNorm-fill: never throws on hostile atmosphere input', () => {
    const hostile = {
      get clouds(): unknown {
        throw new Error('boom');
      },
    };
    expect(() => normalizeScene({ sky: { atmosphere: hostile } })).not.toThrow();
    expect(normalizeScene({ sky: { atmosphere: hostile } })).toEqual(DEFAULT_SCENE);
    fc.assert(
      fc.property(fc.anything({ maxDepth: 3, withNullPrototype: true, withBoxedValues: true }), (atmosphere) => {
        expect(sceneProblems(normalizeScene({ sky: { atmosphere } }))).toEqual([]);
      }),
      { numRuns: 500 },
    );
  });
});

describe('normalizeScene: terrain shape', () => {
  it('fills a missing or partial shape from DEFAULT_SHAPE, one field at a time', () => {
    expect(DEFAULT_SCENE.terrain.shape).toEqual(DEFAULT_SHAPE);
    expect(DEFAULT_SHAPE).toEqual({ roughness: 1, erosion: 0, terraces: 0, terraceStrength: 1 });
    expect(isDefaultShape(DEFAULT_SHAPE)).toBe(true);
    const { shape: _dropped, ...oldTerrain } = DEFAULT_SCENE.terrain;
    expect(normalizeScene({ ...DEFAULT_SCENE, terrain: oldTerrain }).terrain.shape).toEqual(DEFAULT_SHAPE);
    expect(normalizeScene(undefined).terrain.shape).toEqual(DEFAULT_SHAPE);
    expect(normalizeScene({ terrain: { shape: { terraces: 5 } } }).terrain.shape).toEqual({ ...DEFAULT_SHAPE, terraces: 5 });
    expect(withField('terrain.shape', 'rough').terrain.shape).toEqual(DEFAULT_SHAPE);
    expect(withField('terrain.shape', [1.5, 0.2]).terrain.shape).toEqual(DEFAULT_SHAPE);
  });

  it('clamps, snaps and defaults each field; terraces are whole numbers and never -0', () => {
    expect(withField('terrain.shape.roughness', 3).terrain.shape.roughness).toBe(2);
    expect(withField('terrain.shape.roughness', -1).terrain.shape.roughness).toBe(0);
    expect(withField('terrain.shape.roughness', 0.123).terrain.shape.roughness).toBe(0.12);
    expect(withField('terrain.shape.roughness', NaN).terrain.shape.roughness).toBe(1);
    expect(withField('terrain.shape.erosion', Infinity).terrain.shape.erosion).toBe(0);
    expect(withField('terrain.shape.erosion', 0.456).terrain.shape.erosion).toBe(0.46);
    expect(withField('terrain.shape.terraces', 6.6).terrain.shape.terraces).toBe(7);
    expect(withField('terrain.shape.terraces', 6.4).terrain.shape.terraces).toBe(6);
    expect(withField('terrain.shape.terraces', 40).terrain.shape.terraces).toBe(12);
    expect(withField('terrain.shape.terraces', null).terrain.shape.terraces).toBe(0);
    expect(withField('terrain.shape.terraceStrength', 1.2).terrain.shape.terraceStrength).toBe(1);
    expect(withField('terrain.shape.terraceStrength', '0.5').terrain.shape.terraceStrength).toBe(1);
    // JSON writes -0 as 0, so -0 must never survive normalization.
    expect(Object.is(normalizeShape({ terraces: -0 }).terraces, 0)).toBe(true);
    expect(Object.is(normalizeShape({ terraces: -0.3 }).terraces, 0)).toBe(true);
    expect(Object.is(normalizeShape({ erosion: -0.001 }).erosion, 0)).toBe(true);
    expect(Object.is(normalizeShape({ roughness: -0 }).roughness, 0)).toBe(true);
  });

  it('is idempotent, JSON-safe and never aliases DEFAULT_SHAPE', () => {
    const once = normalizeShape(undefined);
    expect(once).toEqual(DEFAULT_SHAPE);
    expect(once).not.toBe(DEFAULT_SHAPE);
    expect(normalizeScene(DEFAULT_SCENE).terrain.shape).not.toBe(DEFAULT_SHAPE);
    fc.assert(
      fc.property(fc.anything({ maxDepth: 2, withNullPrototype: true, withBoxedValues: true }), arbRawScene, (shape, raw) => {
        const s = normalizeShape(shape);
        expect(normalizeShape(s)).toEqual(s);
        expect(JSON.parse(JSON.stringify(s))).toEqual(s);
        const scene = normalizeScene(raw);
        expect(normalizeScene(scene).terrain.shape).toEqual(scene.terrain.shape);
        expect(sceneProblems(normalizeScene({ terrain: { shape } }))).toEqual([]);
      }),
      { numRuns: 500 },
    );
  });

  it('isDefaultShape is true only for the default, field for field', () => {
    expect(isDefaultShape(normalizeShape({}))).toBe(true);
    for (const patch of [{ roughness: 1.01 }, { erosion: 0.01 }, { terraces: 1 }, { terraceStrength: 0.99 }]) {
      expect(isDefaultShape(normalizeShape({ ...DEFAULT_SHAPE, ...patch })), JSON.stringify(patch)).toBe(false);
    }
  });
});

describe('normalizeScene: objects', () => {
  const obj = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ ...DEFAULT_OBJECT, ...extra });
  const objectsOf = (objects: unknown): SceneObject[] => normalizeScene({ ...DEFAULT_SCENE, objects }).objects;

  it('an absent or non-array objects value opens with no objects', () => {
    const { objects: _none, ...older } = DEFAULT_SCENE;
    expect(normalizeScene(older).objects).toEqual([]);
    for (const value of [undefined, null, 0, 'sphere', true, {}, { 0: DEFAULT_OBJECT, length: 1 }, NaN]) {
      expect(objectsOf(value), String(value)).toEqual([]);
    }
  });

  it('skips elements that are not plain objects, keeping the order of the rest', () => {
    const a = obj({ kind: 'cube', u: 0.1 });
    const b = obj({ kind: 'cone', u: 0.2 });
    const got = objectsOf([null, a, 7, 'cube', [DEFAULT_OBJECT], b, undefined]);
    expect(got.map((o) => [o.kind, o.u])).toEqual([
      ['cube', 0.1],
      ['cone', 0.2],
    ]);
  });

  it(`keeps the first ${OBJECT_COUNT_MAX} valid objects in order; skipped elements before the cap do not count`, () => {
    const many = Array.from({ length: 20 }, (_, i) => obj({ u: i / 100 }));
    const raw = [null, 'x', ...many];
    const got = objectsOf(raw);
    expect(got).toHaveLength(OBJECT_COUNT_MAX);
    expect(got.map((o) => o.u)).toEqual(many.slice(0, OBJECT_COUNT_MAX).map((o) => o.u));
  });

  it('a huge hostile array costs one short pass', () => {
    const huge = new Array(2_000_000).fill(DEFAULT_OBJECT);
    const t = performance.now();
    expect(objectsOf(huge)).toHaveLength(OBJECT_COUNT_MAX);
    expect(performance.now() - t).toBeLessThan(timingLimit(50));
  });

  it('unknown kinds and materials fall back to DEFAULT_OBJECT, field by field', () => {
    const [o] = objectsOf([obj({ kind: 'pyramid', material: 'marble', u: 0.25 })]);
    expect(o).toEqual({ ...DEFAULT_OBJECT, u: 0.25 });
    const [p] = objectsOf([{ material: 'gold' }]);
    expect(p).toEqual({ ...DEFAULT_OBJECT, material: 'gold' });
  });

  it('clamps out-of-range numbers and defaults non-finite ones', () => {
    const [a] = objectsOf([obj({ u: -3, v: 7, lift: -1, size: 9, yaw: 1e300 })]);
    expect([a.u, a.v, a.lift, a.size]).toEqual([0, 1, OBJECT_LIFT_MIN, OBJECT_SIZE_MAX]);
    const [b] = objectsOf([obj({ u: 2, v: -2, lift: 9, size: 0 })]);
    expect([b.u, b.v, b.lift, b.size]).toEqual([1, 0, OBJECT_LIFT_MAX, OBJECT_SIZE_MIN]);
    const [c] = objectsOf([obj({ u: NaN, v: Infinity, lift: -Infinity, size: '0.2', yaw: null })]);
    expect(c).toEqual(DEFAULT_OBJECT);
  });

  it('snaps u, v, lift and size to 0.001 and wraps yaw into [0, 360) on 0.1 degrees', () => {
    const [o] = objectsOf([obj({ u: 0.12345, v: 0.98765, lift: 0.01249, size: 0.0805, yaw: -30.04 })]);
    expect([o.u, o.v, o.lift, o.size, o.yaw]).toEqual([0.123, 0.988, 0.012, 0.081, 330]);
    expect(objectsOf([obj({ yaw: 359.97 })])[0].yaw).toBe(0);
    expect(objectsOf([obj({ yaw: 720.04 })])[0].yaw).toBe(0);
    expect(objectsOf([obj({ yaw: 359.94 })])[0].yaw).toBe(359.9);
  });

  it('never keeps -0', () => {
    const [o] = objectsOf([obj({ u: -0, v: -0.0001, lift: -0.0004, yaw: -0.04 })]);
    for (const x of [o.u, o.v, o.lift, o.yaw]) expect(Object.is(x, -0)).toBe(false);
  });

  it('drops extra keys and returns exactly the seven link keys in link order', () => {
    const [o] = objectsOf([{ ...DEFAULT_OBJECT, colour: 'red', size: 0.1, extra: { deep: 1 } }]);
    expect(Object.keys(o)).toEqual(['kind', 'material', 'u', 'v', 'lift', 'size', 'yaw']);
    expect(normalizeObject('sphere')).toBeNull();
    expect(normalizeObject([DEFAULT_OBJECT])).toBeNull();
  });

  it('normalizing twice changes nothing', () => {
    fc.assert(
      fc.property(fc.array(fc.anything({ maxDepth: 2 }), { maxLength: 16 }), (objects) => {
        const once = normalizeScene({ ...DEFAULT_SCENE, objects });
        expect(normalizeScene(once)).toEqual(once);
        expect(sceneProblems(once)).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });
});

describe('scenesEqual', () => {
  it('is true for a scene and its normalized copy', () => {
    fc.assert(
      fc.property(arbScene, (s) => {
        expect(scenesEqual(s, normalizeScene(s))).toBe(true);
        expect(scenesEqual(s, JSON.parse(JSON.stringify(s)) as Scene)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it('agrees with toEqual on pairs of scenes', () => {
    fc.assert(
      fc.property(arbScene, arbScene, (a, b) => {
        const structurallyEqual = JSON.stringify(a) === JSON.stringify(b);
        expect(scenesEqual(a, b)).toBe(structurallyEqual);
      }),
      { numRuns: 300 },
    );
  });

  it('notices a change anywhere, including deep inside a stroke', () => {
    const base = withField('terrain.strokes', [stroke([1, 2, 3, 4])]);
    const moved = withField('terrain.strokes', [stroke([1, 2, 3, 5])]);
    expect(scenesEqual(base, moved)).toBe(false);
    expect(scenesEqual(base, { ...base, camera: { ...base.camera, fov: 43 } })).toBe(false);
    expect(scenesEqual(base, { ...base, water: { ...base.water, enabled: !base.water.enabled } })).toBe(false);
    expect(scenesEqual(base, { ...base })).toBe(true);
  });
});
