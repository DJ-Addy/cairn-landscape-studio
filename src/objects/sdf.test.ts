/** The object shapes, their CPU distance functions and picking (objects spec R2.2-R2.5, R4.7, R5.8). */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { HEIGHT_SCALE, HEIGHTMAP_SIZE, OBJECT_SIZE_MAX, OBJECT_SIZE_MIN, TERRAIN_EDGE_FADE } from '../scene/constants';
import { DEFAULT_OBJECT, DEFAULT_SCENE } from '../scene/defaults';
import type { Vec3 } from '../scene/math';
import { OBJECT_KINDS, type ObjectKind, type SceneObject } from '../scene/types';
import { buildHeightmap, sampleHeight } from '../terrain';
import { timingLimit } from '../testTiming';
import { OBJECT_SHAPES } from './shapes';
import { OBJ_HIT, objectBound, objectOrigin, pickObject, sdfObject, sdfShape, terrainHeightAt } from './sdf';

const flat = new Float32Array(HEIGHTMAP_SIZE * HEIGHTMAP_SIZE); // all zero: objects rest on y = lift
const heights = buildHeightmap(DEFAULT_SCENE.terrain);
const obj = (extra: Partial<SceneObject> = {}): SceneObject => ({ ...DEFAULT_OBJECT, ...extra });

/** Points on each kind's surface, in units of size (local space, unturned). */
const SURFACE: Record<ObjectKind, Vec3[]> = {
  sphere: [
    [0, 2, 0],
    [1, 1, 0],
    [0, 0, 0],
    [0, 1, -1],
  ],
  cube: [
    [0, 2, 0],
    [1, 1, 0],
    [0, 0, 0],
    [0, 1, -1],
    [0.5, 1.4, 1],
  ],
  cylinder: [
    [0, 2, 0],
    [1, 1, 0],
    [0, 0, 0],
    [0, 0.7, -1],
  ],
  cone: [
    [0, 2, 0],
    [0, 0, 0],
    [0.5, 1, 0],
    [0, 0.4, 0.8],
  ],
  torus: [
    [0, 2.5, 0],
    [0, 0, 0],
    [0, 1.25, 1.25],
    [0, 1.25, -1.25],
    [0.25, 1.25, 1],
  ],
  cairn: [
    [0.04, 0, 0],
    [0.03, 1.78, -0.02],
  ],
};

/** A point inside each kind, in units of size. */
const INSIDE: Record<ObjectKind, Vec3> = {
  sphere: [0, 1, 0],
  cube: [0.5, 0.5, -0.5],
  cylinder: [0.3, 1.6, 0.2],
  cone: [0.1, 0.5, 0.1],
  torus: [0, 0.1, 0],
  cairn: [0, 1.05, 0],
};

describe('object SDFs', () => {
  it('each SDF is 0 on known surface points, negative inside and positive outside', () => {
    for (const kind of OBJECT_KINDS) {
      for (const s of [OBJECT_SIZE_MIN, 0.08, OBJECT_SIZE_MAX]) {
        for (const p of SURFACE[kind]) {
          const d = sdfShape(kind, [p[0] * s, p[1] * s, p[2] * s], s);
          expect(Math.abs(d), `${kind} ${s} at ${p.join(', ')}`).toBeLessThan(2e-3 * s);
        }
        const q = INSIDE[kind];
        expect(sdfShape(kind, [q[0] * s, q[1] * s, q[2] * s], s), `${kind} inside`).toBeLessThan(0);
        expect(sdfShape(kind, [0, 3 * s, 0], s), `${kind} above`).toBeGreaterThan(0);
        expect(sdfShape(kind, [2.5 * s, s, 0], s), `${kind} beside`).toBeGreaterThan(0);
      }
    }
  });

  it('every kind has its lowest point at local y = 0', () => {
    for (const kind of OBJECT_KINDS) {
      const s = 0.1;
      let touches = false;
      for (let x = -1.5; x <= 1.5; x += 0.05) {
        for (let z = -1.5; z <= 1.5; z += 0.05) {
          expect(sdfShape(kind, [x * s, -0.002 * s, z * s], s), `${kind} below at ${x}, ${z}`).toBeGreaterThan(0);
          if (sdfShape(kind, [x * s, 0.01 * s, z * s], s) < 0) touches = true;
        }
      }
      expect(touches, `${kind} reaches y = 0`).toBe(true);
    }
  });

  it('every point with negative distance lies inside the bounding sphere (every kind, size and turn)', () => {
    const unit = fc.double({ min: -2.2, max: 2.2, noNaN: true });
    fc.assert(
      fc.property(
        fc.constantFrom(...OBJECT_KINDS),
        fc.double({ min: OBJECT_SIZE_MIN, max: OBJECT_SIZE_MAX, noNaN: true }),
        fc.integer({ min: 0, max: 3599 }),
        (kind, size, yaw10) => {
          const o = obj({ kind, size, yaw: yaw10 / 10, lift: 0.1 });
          const origin = objectOrigin(flat, o);
          const { centre, radius } = objectBound(o, origin);
          const pts = fc.sample(fc.tuple(unit, unit, unit), { numRuns: 2000, seed: yaw10 });
          for (const [x, y, z] of pts) {
            const p: Vec3 = [centre[0] + x * size, centre[1] + y * size, centre[2] + z * size];
            if (sdfObject(o, origin, p) < 0) {
              const r = Math.hypot(p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]);
              expect(r, `${kind} size ${size}`).toBeLessThanOrEqual(radius);
            }
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it('the shape table bounds reach the base and stay tight enough to cull', () => {
    for (const kind of OBJECT_KINDS) {
      const b = OBJECT_SHAPES[kind].bound;
      expect(b.r).toBeLessThanOrEqual(1.74);
      expect(b.y - b.r).toBeLessThanOrEqual(0);
    }
  });

  it('turning a cube, a ring or a cairn changes its distance at a point; a sphere, cylinder or cone does not', () => {
    const p: Vec3 = [0.1, 0.06, 0.05];
    for (const kind of OBJECT_KINDS) {
      const a = sdfObject(obj({ kind, yaw: 0 }), [0, 0, 0], p);
      const b = sdfObject(obj({ kind, yaw: 37 }), [0, 0, 0], p);
      if (OBJECT_SHAPES[kind].turns) expect(Math.abs(a - b), kind).toBeGreaterThan(1e-4);
      else expect(Math.abs(a - b), kind).toBeLessThan(1e-9);
    }
  });

  it('terrainHeightAt equals sampleHeight x HEIGHT_SCALE inside the tile and fades to 0 at the edge', () => {
    for (const [x, z] of [
      [0, 0],
      [0.18, -0.104],
      [-0.5, 0.7],
      [0.9, -0.9],
    ]) {
      const expected = sampleHeight(heights, x * 0.5 + 0.5, z * 0.5 + 0.5) * HEIGHT_SCALE;
      expect(terrainHeightAt(heights, x, z)).toBeCloseTo(expected, 12);
    }
    const ones = new Float32Array(HEIGHTMAP_SIZE * HEIGHTMAP_SIZE).fill(1);
    expect(terrainHeightAt(ones, 1, 0)).toBe(0);
    expect(terrainHeightAt(ones, 0, -1)).toBe(0);
    expect(terrainHeightAt(ones, 1.3, 0.2)).toBe(0);
    expect(terrainHeightAt(ones, 1 - TERRAIN_EDGE_FADE, 0)).toBeCloseTo(HEIGHT_SCALE, 12);
    const mid = terrainHeightAt(ones, 1 - TERRAIN_EDGE_FADE / 2, 0);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(HEIGHT_SCALE);
  });

  it('objectOrigin seats the object on the terrain under (u, v) plus its lift', () => {
    const o = obj({ u: 0.59, v: 0.448, lift: 0.02 });
    const [x, y, z] = objectOrigin(heights, o);
    expect(x).toBeCloseTo(0.18, 12);
    expect(z).toBeCloseTo(-0.104, 12);
    expect(y).toBeCloseTo(terrainHeightAt(heights, x, z) + 0.02, 12);
  });
});

describe('pickObject', () => {
  const sphere = obj({ kind: 'sphere', u: 0.5, v: 0.5, size: 0.1, lift: 0 });
  const tolerance = (t: number) => OBJ_HIT * (1 + t) + 1e-4;

  it('a ray straight down onto a sphere hits its top at the expected t', () => {
    const hit = pickObject([sphere], flat, [0, 1, 0], [0, -1, 0]);
    expect(hit?.index).toBe(0);
    expect(Math.abs(hit!.t - 0.8)).toBeLessThan(tolerance(0.8));
  });

  it('a ray beside it misses', () => {
    expect(pickObject([sphere], flat, [0.11, 1, 0], [0, -1, 0])).toBeNull();
    expect(pickObject([sphere], flat, [0, 1, 0], [0, 1, 0])).toBeNull();
  });

  it('of two objects in line the nearer wins, whatever their order', () => {
    const near = obj({ u: 0.7, v: 0.5, size: 0.05 });
    const far = obj({ u: 0.3, v: 0.5, size: 0.05 });
    const origin: Vec3 = [2, 0.05, 0];
    const dir: Vec3 = [-1, 0, 0];
    expect(pickObject([near, far], flat, origin, dir)?.index).toBe(0);
    expect(pickObject([far, near], flat, origin, dir)?.index).toBe(1);
    expect(Math.abs(pickObject([far, near], flat, origin, dir)!.t - (2 - 0.4 - 0.05))).toBeLessThan(tolerance(1.55));
  });

  it('an origin inside an object skips it and finds the one behind', () => {
    const big = obj({ u: 0.5, v: 0.5, size: 0.2 });
    const behind = obj({ u: 0.2, v: 0.5, size: 0.05 });
    expect(pickObject([big, behind], flat, [0, 0.1, 0], [-1, 0, 0])?.index).toBe(1);
  });

  it('returns null for no objects and for a zero or non-finite ray', () => {
    expect(pickObject([], flat, [0, 1, 0], [0, -1, 0])).toBeNull();
    expect(pickObject([sphere], flat, [0, 1, 0], [0, 0, 0])).toBeNull();
    expect(pickObject([sphere], flat, [0, 1, 0], [NaN, -1, 0])).toBeNull();
    expect(pickObject([sphere], flat, [NaN, 1, 0], [0, -1, 0])).toBeNull();
    expect(pickObject([sphere], flat, [0, Infinity, 0], [0, -1, 0])).toBeNull();
  });

  it('follows the terrain under it: an object on a peak is hit at its seated height', () => {
    const peak = obj({ u: 0.619, v: 0.541, size: 0.05 });
    const [x, y, z] = objectOrigin(heights, peak);
    const hit = pickObject([peak], heights, [x, 1, z], [0, -1, 0]);
    expect(Math.abs(hit!.position[1] - (y + 0.1))).toBeLessThan(tolerance(1));
  });

  it('picks among 12 large objects in under 0.5 ms (fastest of 7)', () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      obj({ kind: OBJECT_KINDS[i % 6], size: OBJECT_SIZE_MAX, u: 0.3 + 0.04 * i, v: 0.5 + 0.02 * (i % 3), yaw: i * 30 }),
    );
    const origin: Vec3 = [1.891, 0.388, -1.092];
    let best = Infinity;
    for (let run = 0; run < 7; run++) {
      const t = performance.now();
      for (let k = 0; k < 20; k++) pickObject(many, heights, origin, [-0.86, -0.12 + k * 0.004, 0.49]);
      best = Math.min(best, (performance.now() - t) / 20);
    }
    console.info(`[objects] pickObject, 12 objects of size ${OBJECT_SIZE_MAX}: ${best.toFixed(3)} ms`);
    expect(best).toBeLessThan(timingLimit(0.5));
  });
});
