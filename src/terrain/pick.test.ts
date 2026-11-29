import { timingLimit } from '../testTiming';
import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import { HEIGHT_SCALE, HEIGHTMAP_SIZE } from '../scene/constants';
import { cameraBasis, screenRay, type Vec3 } from '../scene/math';
import { generateBase } from './generate';
import { sampleHeight } from './heightfield';
import { pickTerrain } from './pick';

const N = HEIGHTMAP_SIZE;
let h: Float32Array;
beforeAll(() => {
  h = generateBase(2718, 'peaks');
});

/** World x, z of a texel centre. */
const texelWorld = (x: number, y: number): [number, number] => [((x + 0.5) / N) * 2 - 1, ((y + 0.5) / N) * 2 - 1];

describe('pickTerrain', () => {
  it('a ray straight down at a texel hits that texel at its uv and height', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: N - 1 }), fc.integer({ min: 0, max: N - 1 }), (x, y) => {
        const [wx, wz] = texelWorld(x, y);
        const hit = pickTerrain(h, [wx, 2, wz], [0, -1, 0]);
        expect(hit).not.toBeNull();
        expect(hit!.texelX).toBe(x);
        expect(hit!.texelY).toBe(y);
        expect(hit!.u).toBeCloseTo((x + 0.5) / N, 9);
        expect(hit!.v).toBeCloseTo((y + 0.5) / N, 9);
        expect(hit!.position[1]).toBeCloseTo(h[y * N + x] * HEIGHT_SCALE, 6);
      }),
      { numRuns: 200 },
    );
  });

  it('finds the first surface crossing of an oblique camera ray', () => {
    const basis = cameraBasis({ yaw: 35, pitch: 22, distance: 2.4, fov: 45 });
    let hits = 0;
    for (let k = 0; k < 400; k++) {
      const { origin, dir } = screenRay(basis, (k % 20) / 10 - 0.95, Math.floor(k / 20) / 10 - 0.95, 16 / 9);
      const hit = pickTerrain(h, origin, dir);
      if (!hit) continue;
      hits++;
      const p = hit.position;
      const ground = HEIGHT_SCALE * sampleHeight(h, hit.u, hit.v);
      expect(Math.abs(p[1] - ground)).toBeLessThan(1e-4);
      // Every earlier point along the ray, sampled finely, is above the ground.
      const t = Math.hypot(p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]);
      for (let s = 0.02; s < 1; s += 0.02) {
        const q: Vec3 = [origin[0] + dir[0] * t * s, origin[1] + dir[1] * t * s, origin[2] + dir[2] * t * s];
        if (Math.abs(q[0]) > 1 || Math.abs(q[2]) > 1) continue;
        expect(q[1]).toBeGreaterThan(HEIGHT_SCALE * sampleHeight(h, (q[0] + 1) / 2, (q[2] + 1) / 2) - 1e-4);
      }
    }
    expect(hits).toBeGreaterThan(100);
  });

  it('a ray pointing away from the terrain misses', () => {
    expect(pickTerrain(h, [0, 1, 0], [0, 1, 0])).toBeNull(); // straight up
    expect(pickTerrain(h, [3, 0.2, 0], [1, 0, 0])).toBeNull(); // outside, heading away
    expect(pickTerrain(h, [3, 1, 3], [1, -0.1, 1])).toBeNull();
    expect(pickTerrain(h, [0, 1, 0], [0, 0, 0])).toBeNull(); // degenerate direction
    expect(pickTerrain(h, [0, 1, 0], [NaN, -1, 0])).toBeNull();
  });

  it('a ray that would only meet the ground plane outside the tile misses', () => {
    expect(pickTerrain(h, [-3, 0.5, 0], [0.2, -1, 0])).toBeNull();
  });

  it('does not need a normalized direction', () => {
    const [wx, wz] = texelWorld(40, 200);
    const a = pickTerrain(h, [wx, 1, wz], [0, -1, 0]);
    const b = pickTerrain(h, [wx, 1, wz], [0, -37, 0]);
    expect(a).not.toBeNull();
    expect(b).toEqual(a);
  });

  it('runs well under a millisecond per pick', () => {
    const basis = cameraBasis({ yaw: 10, pitch: 8, distance: 3, fov: 50 });
    const rays = Array.from({ length: 300 }, (_, k) => screenRay(basis, (k % 30) / 15 - 1, Math.floor(k / 30) / 5 - 1, 1.6));
    for (const r of rays) pickTerrain(h, r.origin, r.dir); // warm up
    const t0 = performance.now();
    for (const r of rays) pickTerrain(h, r.origin, r.dir);
    expect((performance.now() - t0) / rays.length).toBeLessThan(timingLimit(0.5));
  });
});
