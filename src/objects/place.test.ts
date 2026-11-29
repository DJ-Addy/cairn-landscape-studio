/** Placement rules and the bench object sets (objects spec R7.1-R7.4, the renderer tasks' bench scenes). */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { OBJECT_COUNT_MAX, OBJECT_LIFT_MAX, OBJECT_SIZE_MAX } from '../scene/constants';
import { DEFAULT_OBJECT, DEFAULT_SCENE } from '../scene/defaults';
import { cameraBasis, dot, sub } from '../scene/math';
import type { SceneObject } from '../scene/types';
import { normalizeObject } from '../scene/validate';
import { buildHeightmap } from '../terrain';
import { BENCH_OBJECTS } from './benchScenes';
import { DROP_CLEARANCE, DROP_STEP, DROP_STEPS_MAX, dropSpot, duplicateSpot, liftToWater } from './place';
import { objectBound, objectOrigin } from './sdf';

const at = (u: number, v: number): SceneObject => ({ ...DEFAULT_OBJECT, u, v });
const onGrid = (x: number) => Math.round(x * 1000) / 1000 === x && !Object.is(x, -0);
const unit = fc.integer({ min: 0, max: 1000 }).map((n) => n / 1000);

describe('dropSpot', () => {
  it('returns the spot itself when nothing is near it', () => {
    expect(dropSpot([], { u: 0.59, v: 0.448 })).toEqual({ u: 0.59, v: 0.448 });
    expect(dropSpot([at(0.2, 0.2)], { u: 0.59, v: 0.448 })).toEqual({ u: 0.59, v: 0.448 });
  });

  it('steps out of a placed object by one spiral step of 0.04', () => {
    const spot = dropSpot([at(0.5, 0.5)], { u: 0.5, v: 0.5 });
    expect(Math.hypot(spot.u - 0.5, spot.v - 0.5)).toBeCloseTo(DROP_STEP, 2);
  });

  it(`never stacks within ${DROP_CLEARANCE} of any of ${OBJECT_COUNT_MAX - 1} placed objects, and stays in [0, 1] on the grid`, () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(unit, unit), { minLength: OBJECT_COUNT_MAX - 1, maxLength: OBJECT_COUNT_MAX - 1 }), unit, unit, (spots, u, v) => {
        const placed = spots.map(([a, b]) => at(a, b));
        const s = dropSpot(placed, { u, v });
        expect(s.u).toBeGreaterThanOrEqual(0);
        expect(s.u).toBeLessThanOrEqual(1);
        expect(s.v).toBeGreaterThanOrEqual(0);
        expect(s.v).toBeLessThanOrEqual(1);
        expect(onGrid(s.u) && onGrid(s.v)).toBe(true);
        for (const o of placed) expect(Math.hypot(o.u - s.u, o.v - s.v)).toBeGreaterThanOrEqual(DROP_CLEARANCE);
      }),
      { numRuns: 500 },
    );
  });

  it('crowds round the same spot a dozen times without stacking two', () => {
    const placed: SceneObject[] = [];
    for (let i = 0; i < OBJECT_COUNT_MAX; i++) {
      const s = dropSpot(placed, { u: 0.5, v: 0.5 });
      for (const o of placed) expect(Math.hypot(o.u - s.u, o.v - s.v)).toBeGreaterThanOrEqual(DROP_CLEARANCE);
      placed.push(at(s.u, s.v));
    }
  });

  it(`stops after ${DROP_STEPS_MAX} steps when every spot is taken`, () => {
    // A dense field of objects every 0.01: nothing is clear, so it returns the last step.
    const field: SceneObject[] = [];
    for (let u = 0; u <= 1.0001; u += 0.01) for (let v = 0; v <= 1.0001; v += 0.01) field.push(at(u, v));
    const s = dropSpot(field, { u: 0.5, v: 0.5 });
    const r = DROP_STEP * DROP_STEPS_MAX;
    expect(Math.hypot(s.u - 0.5, s.v - 0.5)).toBeCloseTo(r, 2);
  });

  it('clamps a spot outside the tile and survives non-finite input', () => {
    expect(dropSpot([], { u: 1.4, v: -0.2 })).toEqual({ u: 1, v: 0 });
    expect(dropSpot([], { u: NaN, v: Infinity })).toEqual({ u: 0.5, v: 0.5 });
  });
});

describe('duplicateSpot', () => {
  it('moves the copy 0.03 in u and in v', () => {
    expect(duplicateSpot(at(0.5, 0.25))).toEqual({ u: 0.53, v: 0.28 });
  });

  it('flips to -0.03 on an axis where +0.03 would leave the tile, each axis on its own', () => {
    expect(duplicateSpot(at(1, 0.5))).toEqual({ u: 0.97, v: 0.53 });
    expect(duplicateSpot(at(0.5, 1))).toEqual({ u: 0.53, v: 0.97 });
    expect(duplicateSpot(at(0.98, 0.99))).toEqual({ u: 0.95, v: 0.96 });
    expect(duplicateSpot(at(0.97, 0))).toEqual({ u: 1, v: 0.03 });
  });
});

describe('liftToWater', () => {
  it('is 0 above the water, the gap below it, clamped and on the grid', () => {
    expect(liftToWater(0.2, 0.084)).toBe(0);
    expect(liftToWater(0.084, 0.084)).toBe(0);
    expect(liftToWater(0.05, 0.084)).toBe(0.034);
    expect(liftToWater(-1, 0.3)).toBe(OBJECT_LIFT_MAX);
    expect(liftToWater(0.01234, 0.1)).toBe(0.088);
    expect(liftToWater(NaN, 0.1)).toBe(0);
  });
});

describe('BENCH_OBJECTS', () => {
  it('every entry is already normalized', () => {
    for (const [name, list] of Object.entries(BENCH_OBJECTS)) {
      expect(list.length, name).toBeGreaterThan(0);
      expect(list.length, name).toBeLessThanOrEqual(OBJECT_COUNT_MAX);
      for (const o of list) expect(normalizeObject(o), name).toEqual(o);
    }
  });

  it('demo has one of each kind, each in a different finish', () => {
    const demo = BENCH_OBJECTS.demo;
    expect(new Set(demo.map((o) => o.kind)).size).toBe(6);
    expect(new Set(demo.map((o) => o.material)).size).toBe(6);
  });

  it('worst has 12 objects of the largest size: four Chrome, four Glass, two Gold, a Checker and a Polished stone', () => {
    const worst = BENCH_OBJECTS.worst;
    expect(worst).toHaveLength(12);
    for (const o of worst) expect(o.size).toBe(OBJECT_SIZE_MAX);
    const count = (m: string) => worst.filter((o) => o.material === m).length;
    expect([count('mirrorChrome'), count('clearGlass'), count('gold'), count('checker'), count('polishedStone')]).toEqual([4, 4, 2, 1, 1]);
  });

  it('every demo and worst object projects inside the default 1280 x 720 frame', () => {
    const h = buildHeightmap(DEFAULT_SCENE.terrain);
    const b = cameraBasis(DEFAULT_SCENE.camera);
    for (const o of [...BENCH_OBJECTS.demo, ...BENCH_OBJECTS.worst, ...BENCH_OBJECTS.one]) {
      const { centre } = objectBound(o, objectOrigin(h, o));
      const d = sub(centre, b.position);
      const z = dot(d, b.forward);
      const x = dot(d, b.right) / z / (b.tanHalfFov * (1280 / 720));
      const y = dot(d, b.up) / z / b.tanHalfFov;
      expect(z, `${o.kind} at ${o.u}, ${o.v}`).toBeGreaterThan(0);
      expect(Math.abs(x), `${o.kind} at ${o.u}, ${o.v}`).toBeLessThan(1);
      expect(Math.abs(y), `${o.kind} at ${o.u}, ${o.v}`).toBeLessThan(1);
    }
  });

  it('tall rises far above the terrain box on the highest texel', () => {
    const [o] = BENCH_OBJECTS.tall;
    expect(o.size).toBe(OBJECT_SIZE_MAX);
    expect(o.lift).toBe(OBJECT_LIFT_MAX);
    const h = buildHeightmap(DEFAULT_SCENE.terrain);
    const { centre, radius } = objectBound(o, objectOrigin(h, o));
    expect(centre[1] + radius).toBeGreaterThan(1.2); // the terrain box tops out at 0.42
  });
});
