import { describe, expect, it } from 'vitest';
import { HEIGHTMAP_SIZE } from '../scene/constants';
import type { BrushStroke } from '../scene/types';
import { applyStroke } from './brush';
import { generateBase } from './generate';
import { buildHeightmap, randomSeed, sampleHeight } from './heightfield';

const N = HEIGHTMAP_SIZE;

describe('heightfield', () => {
  it('buildHeightmap is the base terrain with every stroke replayed in order', () => {
    const strokes: BrushStroke[] = [
      { mode: 'raise', radius: 20, strength: 0.8, points: [100, 100, 105, 102, 110, 104] },
      { mode: 'smooth', radius: 12, strength: 0.5, points: [104, 101] },
      { mode: 'lower', radius: 6, strength: 1, points: [30, 220, 32, 221] },
    ];
    const expected = generateBase(5, 'mesa');
    for (const s of strokes) applyStroke(expected, s);
    expect(buildHeightmap({ seed: 5, preset: 'mesa', strokes })).toEqual(expected);
  });

  it('returns a fresh array each time, so callers can sculpt it freely', () => {
    const terrain = { seed: 9, preset: 'dunes' as const, strokes: [] };
    const a = buildHeightmap(terrain);
    a.fill(0);
    expect(buildHeightmap(terrain)).toEqual(generateBase(9, 'dunes'));
  });

  it('sampleHeight interpolates bilinearly between texel centres and clamps uv', () => {
    const h = new Float32Array(N * N);
    h[10 * N + 20] = 1;
    expect(sampleHeight(h, 20.5 / N, 10.5 / N)).toBe(1);
    expect(sampleHeight(h, 21 / N, 10.5 / N)).toBeCloseTo(0.5, 12);
    expect(sampleHeight(h, 21 / N, 11 / N)).toBeCloseTo(0.25, 12);
    const ramp = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) ramp[y * N + x] = x / (N - 1);
    expect(sampleHeight(ramp, -5, 0.5)).toBe(0);
    expect(sampleHeight(ramp, 7, 0.5)).toBe(1);
    expect(sampleHeight(ramp, NaN, NaN)).toBe(0);
  });

  it('randomSeed returns uint32 seeds', () => {
    for (let k = 0; k < 100; k++) {
      const s = randomSeed();
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(0xffffffff);
    }
  });
});
