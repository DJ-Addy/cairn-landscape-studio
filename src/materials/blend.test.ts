import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { MATERIAL_IDS } from '../scene/types';
import { band, blendWeights } from './blend';
import { MATERIALS } from './materials';

const anyNumber = fc.oneof(
  fc.double({ min: 0, max: 1, noNaN: true }),
  fc.double({ min: -1e6, max: 1e6, noNaN: true }),
  fc.double(), // includes NaN, ±Infinity, -0
  fc.constantFrom(0, 1, -0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.MIN_VALUE),
);

describe('material blend', () => {
  it('P4: blend weights are non-negative and sum to 1 at every height and slope', () => {
    fc.assert(
      fc.property(fc.constantFrom(...MATERIAL_IDS), anyNumber, anyNumber, (id, height, slope) => {
        const w = blendWeights(height, slope, id);
        expect(w).toHaveLength(4);
        for (const x of w) {
          expect(Number.isFinite(x)).toBe(true);
          expect(x).toBeGreaterThanOrEqual(0);
        }
        expect(Math.abs(w[0] + w[1] + w[2] + w[3] - 1)).toBeLessThanOrEqual(1e-6);
      }),
      { numRuns: 5000 },
    );
  });

  it('P4: out-of-range inputs blend like their clamped values', () => {
    fc.assert(
      fc.property(fc.constantFrom(...MATERIAL_IDS), anyNumber, anyNumber, (id, height, slope) => {
        const clamp = (x: number) => (Number.isNaN(x) ? 0 : Math.min(Math.max(x, 0), 1));
        expect(blendWeights(height, slope, id)).toEqual(blendWeights(clamp(height), clamp(slope), id));
      }),
    );
  });

  it('puts each layer where it belongs', () => {
    for (const id of MATERIAL_IDS) {
      const b = MATERIALS[id].blend;
      expect(blendWeights(0, 0, id)[0]).toBeCloseTo(1, 6); // low and flat: shore
      expect(blendWeights((b.shore[1] + b.peak[0]) / 2, 0, id)[1]).toBeCloseTo(1, 6); // mid
      expect(blendWeights(1, 0, id)[2]).toBeCloseTo(1, 6); // high and flat: peak layer
      expect(blendWeights(0.5, 1, id)[3]).toBeCloseTo(1, 6); // vertical: cliff
    }
  });

  it('band matches smoothstep and is monotone', () => {
    expect(band(0, 1, 0.5)).toBeCloseTo(0.5, 12);
    expect(band(0.2, 0.4, 0.1)).toBe(0);
    expect(band(0.2, 0.4, 0.5)).toBe(1);
    expect(band(0.3, 0.3, 0.29)).toBe(0);
    expect(band(0.3, 0.3, 0.31)).toBe(1);
    fc.assert(
      fc.property(fc.double({ min: -2, max: 2, noNaN: true }), fc.double({ min: -2, max: 2, noNaN: true }), (a, b) => {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        expect(band(0.2, 0.6, lo)).toBeLessThanOrEqual(band(0.2, 0.6, hi));
      }),
    );
  });
});
