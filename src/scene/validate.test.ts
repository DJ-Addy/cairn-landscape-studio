import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCENE } from './defaults';
import { arbRawScene, arbScene, sceneProblems } from './scene.arb';
import { WATER_LEVEL_MAX, WATER_LEVEL_MIN } from './constants';
import { buildHeightmap, generateBase, strokeWork } from '../terrain';
import type { BrushMode, BrushStroke, Scene } from './types';
import { MAX_STROKE_POINTS, MAX_STROKE_WORK, capStrokes, normalizeScene, scenesEqual } from './validate';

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
    expect(Object.keys(s.sky).sort()).toEqual(['haze', 'preset', 'sun']);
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
    buildHeightmap({ seed: 1234, preset: 'peaks', strokes: [] }); // warm the base cache and the JIT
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
    expect(worst).toBeLessThan(400);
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
