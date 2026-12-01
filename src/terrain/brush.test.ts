import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import { BRUSH_RADIUS_MAX, HEIGHTMAP_SIZE } from '../scene/constants';
import { BRUSH_MODES, type BrushMode, type BrushStroke, type DirtyRect } from '../scene/types';
import { timingLimit } from '../testTiming';
import { applyDab, applyStroke, dabSpacing, dabWork, strokeWork, unionRect } from './brush';
import { generateBase } from './generate';

const N = HEIGHTMAP_SIZE;
let base: Float32Array;
beforeAll(() => {
  base = generateBase(2718, 'peaks');
});

type Start = 'terrain' | 'zeros' | 'ones' | 'speckle';
function startMap(kind: Start): Float32Array {
  switch (kind) {
    case 'terrain':
      return base.slice();
    case 'zeros':
      return new Float32Array(N * N);
    case 'ones':
      return new Float32Array(N * N).fill(1);
    case 'speckle': {
      const h = new Float32Array(N * N);
      for (let i = 0; i < h.length; i++) h[i] = (i * 2654435761) % 997 < 498 ? 0 : 1;
      return h;
    }
  }
}

const modeArb = fc.constantFrom<BrushMode>(...BRUSH_MODES);
const startArb = fc.constantFrom<Start>('terrain', 'zeros', 'ones', 'speckle');
/** Anywhere on or off the map, plus the odd non-finite value. */
const coordArb = fc.oneof(
  { weight: 8, arbitrary: fc.double({ min: -80, max: N + 80, noNaN: true }) },
  { weight: 1, arbitrary: fc.constantFrom(NaN, Infinity, -Infinity, -1e9, 1e9) },
);
/** In range most of the time, out of range (and non-finite) some of the time. */
const radiusArb = fc.oneof(
  { weight: 6, arbitrary: fc.integer({ min: 2, max: BRUSH_RADIUS_MAX }) },
  { weight: 2, arbitrary: fc.double({ min: -10, max: 400, noNaN: true }) },
  { weight: 1, arbitrary: fc.constantFrom(NaN, Infinity, 0, -0) },
);
const strengthArb = fc.oneof(
  { weight: 6, arbitrary: fc.integer({ min: 1, max: 100 }).map((k) => k / 100) },
  { weight: 2, arbitrary: fc.double({ min: -5, max: 50, noNaN: true }) },
  { weight: 1, arbitrary: fc.constantFrom(NaN, Infinity, -Infinity, 0) },
);
const dabArb = fc.record({ mode: modeArb, cx: coordArb, cy: coordArb, radius: radiusArb, strength: strengthArb });
const strokeArb: fc.Arbitrary<BrushStroke> = fc.record({
  mode: modeArb,
  radius: radiusArb,
  strength: strengthArb,
  points: fc.array(fc.integer({ min: -60, max: N + 60 }), { maxLength: 40 }),
});
const opArb = fc.oneof(
  dabArb.map((d) => ({ kind: 'dab' as const, ...d })),
  strokeArb.map((s) => ({ kind: 'stroke' as const, stroke: s })),
);

function allValid(h: Float32Array): boolean {
  for (let i = 0; i < h.length; i++) {
    const v = h[i];
    if (!(v >= 0 && v <= 1)) return false; // also rejects NaN
  }
  return true;
}

function inside(r: DirtyRect | null, x: number, y: number): boolean {
  return !!r && x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
}

function changedOutside(before: Float32Array, after: Float32Array, r: DirtyRect | null): number {
  let bad = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (!Object.is(before[i], after[i]) && !inside(r, x, y)) bad++;
    }
  }
  return bad;
}

describe('brush', () => {
  it('P3: no sequence of dabs and strokes pushes a height outside [0, 1]', () => {
    fc.assert(
      fc.property(startArb, fc.array(opArb, { minLength: 1, maxLength: 25 }), (start, ops) => {
        const h = startMap(start);
        for (const op of ops) {
          if (op.kind === 'dab') applyDab(h, op.mode, op.cx, op.cy, op.radius, op.strength);
          else applyStroke(h, op.stroke);
        }
        return allValid(h);
      }),
      { numRuns: 150 },
    );
  });

  it('P3: a heavy stroke at full strength saturates at exactly 0 or 1', () => {
    for (const mode of ['raise', 'lower'] as const) {
      const h = base.slice();
      const points: number[] = [];
      for (let k = 0; k < 400; k++) points.push(128, 128);
      applyStroke(h, { mode, radius: 20, strength: 1, points });
      expect(h[128 * N + 128]).toBe(mode === 'raise' ? 1 : 0);
      expect(allValid(h)).toBe(true);
    }
  });

  it('changes only texels inside the returned DirtyRect, which stays on the map', () => {
    fc.assert(
      fc.property(startArb, dabArb, (start, d) => {
        const before = startMap(start);
        const after = before.slice();
        const r = applyDab(after, d.mode, d.cx, d.cy, d.radius, d.strength);
        for (const k of [r.x0, r.y0, r.x1, r.y1]) if (!Number.isInteger(k) || k < 0 || k > N) return false;
        return changedOutside(before, after, r) === 0;
      }),
      { numRuns: 150 },
    );
  });

  it('applyStroke replays exactly like applying its dabs one by one, with the union rect', () => {
    fc.assert(
      fc.property(startArb, strokeArb, (start, stroke) => {
        const a = startMap(start);
        const b = a.slice();
        const before = a.slice();
        const rect = applyStroke(a, stroke);
        let union: DirtyRect | null = null;
        for (let i = 0; i + 1 < stroke.points.length; i += 2) {
          union = unionRect(union, applyDab(b, stroke.mode, stroke.points[i], stroke.points[i + 1], stroke.radius, stroke.strength));
        }
        for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
        expect(rect).toEqual(union);
        return changedOutside(before, a, rect) === 0;
      }),
      { numRuns: 80 },
    );
  });

  it('raises and lowers under the brush with a smooth falloff', () => {
    const flat = new Float32Array(N * N).fill(0.5);
    const raised = flat.slice();
    applyDab(raised, 'raise', 100, 100, 12, 0.5);
    const lowered = flat.slice();
    applyDab(lowered, 'lower', 100, 100, 12, 0.5);
    const at = (h: Float32Array, x: number, y: number) => h[y * N + x] - 0.5;
    expect(at(raised, 100, 100)).toBeCloseTo(0.025, 5);
    expect(at(lowered, 100, 100)).toBeCloseTo(-0.025, 5);
    // Monotone falloff from the centre to zero at the rim.
    const ring = [0, 3, 6, 9, 11].map((d) => at(raised, 100 + d, 100));
    for (let k = 1; k < ring.length; k++) expect(ring[k]).toBeLessThan(ring[k - 1]);
    expect(at(raised, 112, 100)).toBe(0);
  });

  it('smooth pulls a spike towards its neighbourhood and leaves flat ground alone', () => {
    const h = new Float32Array(N * N).fill(0.3);
    h[64 * N + 64] = 1;
    const r = applyDab(h, 'smooth', 64, 64, 10, 1);
    expect(h[64 * N + 64]).toBeLessThan(0.75);
    expect(h[64 * N + 64]).toBeGreaterThan(0.3);
    expect(h[100 * N + 100]).toBeCloseTo(0.3, 6);
    expect(inside(r, 64, 64)).toBe(true);

    const flat = new Float32Array(N * N).fill(0.5);
    applyDab(flat, 'smooth', 0, 0, 30, 1); // at the corner too: only in-map texels are averaged
    expect(flat.every((v) => Math.abs(v - 0.5) < 1e-6)).toBe(true);
  });

  it('quantizes dab inputs like a committed stroke, so live sculpting and replay agree', () => {
    const live = base.slice();
    applyDab(live, 'raise', 80.4, 90.6, 9.6, 0.4449);
    const replay = base.slice();
    applyStroke(replay, { mode: 'raise', radius: 10, strength: 0.44, points: [80, 91] });
    expect(live).toEqual(replay);
  });

  it('ignores dabs that miss the map or have non-finite input', () => {
    const h = base.slice();
    for (const [cx, cy] of [
      [-60, 100],
      [100, N + 60],
      [NaN, 3],
    ]) {
      const r = applyDab(h, 'raise', cx, cy, 20, 1);
      expect(r.x1 <= r.x0 || r.y1 <= r.y0).toBe(true);
    }
    expect(h).toEqual(base);
    expect(applyStroke(h, { mode: 'raise', radius: 8, strength: 1, points: [] })).toBeNull();
  });

  it('spaces dabs a quarter radius apart, at least one texel', () => {
    expect(dabSpacing(2)).toBe(1);
    expect(dabSpacing(4)).toBe(1);
    expect(dabSpacing(20)).toBe(5);
    expect(dabSpacing(48)).toBe(12);
  });

  it('prices replay work by footprint: bigger brushes and smoothing cost more', () => {
    for (const mode of BRUSH_MODES) {
      for (let r = 2; r < BRUSH_RADIUS_MAX; r++) expect(dabWork(mode, r + 1)).toBeGreaterThan(dabWork(mode, r));
      expect(dabWork(mode, 0)).toBe(dabWork(mode, 2)); // clamped like a dab
      expect(dabWork(mode, 999)).toBe(dabWork(mode, BRUSH_RADIUS_MAX));
    }
    for (let r = 2; r <= BRUSH_RADIUS_MAX; r++) {
      expect(dabWork('raise', r)).toBe(dabWork('lower', r));
      expect(dabWork('smooth', r)).toBeGreaterThan(3 * dabWork('raise', r));
      // At least one unit per texel the dab can touch.
      expect(dabWork('raise', r)).toBeGreaterThanOrEqual((2 * r - 1) ** 2);
    }
    const stroke: BrushStroke = { mode: 'smooth', radius: 12, strength: 0.5, points: [1, 2, 3, 4, 5, 6] };
    expect(strokeWork(stroke)).toBe(3 * dabWork('smooth', 12));
  });

  it('unionRect bounds both rects and treats empty ones as nothing', () => {
    expect(unionRect(null, null)).toBeNull();
    expect(unionRect({ x0: 1, y0: 2, x1: 5, y1: 6 }, null)).toEqual({ x0: 1, y0: 2, x1: 5, y1: 6 });
    expect(unionRect(null, { x0: 0, y0: 0, x1: 0, y1: 0 })).toBeNull();
    expect(unionRect({ x0: 1, y0: 2, x1: 5, y1: 6 }, { x0: 4, y0: 0, x1: 9, y1: 3 })).toEqual({ x0: 1, y0: 0, x1: 9, y1: 6 });
    expect(unionRect({ x0: 1, y0: 2, x1: 5, y1: 6 }, { x0: 7, y0: 7, x1: 7, y1: 9 })).toEqual({ x0: 1, y0: 2, x1: 5, y1: 6 });
  });

  it('one dab (CPU) stays within the 4 ms budget', () => {
    // GPU patch upload is measured separately: render-test.html#patch (patchUploadMs, 0.3-0.6 ms).
    // This test covers only the CPU part: applyDab on the live heightmap Float32Array.
    // Budget: 4 ms per dab (tech.md "Brush dab and patch upload: well under 4 ms").
    // Smooth at radius 48 is the worst case: it reads a neighbourhood for every texel in the footprint.
    const RUNS = 7;
    const h = base.slice();
    let best = Infinity;
    for (let i = 0; i < RUNS; i++) {
      const t0 = performance.now();
      applyDab(h, 'smooth', 128, 128, 48, 1);
      best = Math.min(best, performance.now() - t0);
    }
    console.log(`dab (smooth r=48): fastest of ${RUNS} = ${best.toFixed(3)} ms`);
    expect(best).toBeLessThan(timingLimit(4));
  });
});
