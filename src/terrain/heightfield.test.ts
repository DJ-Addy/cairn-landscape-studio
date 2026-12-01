import { describe, expect, it } from 'vitest';
import { HEIGHTMAP_SIZE } from '../scene/constants';
import { DEFAULT_SHAPE } from '../scene/defaults';
import type { BrushStroke } from '../scene/types';
import { applyStroke } from './brush';
import { generateBase } from './generate';
import { __rememberedBaseKey, __rememberedShapedKey, buildHeightmap, randomSeed, sampleHeight } from './heightfield';
import { DEFAULT_SCENE } from '../scene/defaults';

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
    expect(buildHeightmap({ seed: 5, preset: 'mesa', strokes, shape: DEFAULT_SHAPE })).toEqual(expected);
  });

  it('returns a fresh array each time, so callers can sculpt it freely', () => {
    const terrain = { seed: 9, preset: 'dunes' as const, strokes: [], shape: DEFAULT_SHAPE };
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

  it('buildHeightmap with remember: false keeps the remembered base', () => {
    // The open scene's terrain is remembered; a sample still is built beside it without evicting it.
    const open = { ...DEFAULT_SCENE.terrain, seed: 21, preset: 'mesa' as const };
    const other = { ...DEFAULT_SCENE.terrain, seed: 5512, preset: 'canyon' as const };
    const openMap = buildHeightmap(open);
    expect(__rememberedBaseKey()).toBe('21:mesa');
    const still = buildHeightmap(other, { remember: false });
    expect(still).toEqual(generateBase(5512, 'canyon'));
    expect(__rememberedBaseKey()).toBe('21:mesa');
    // A matching memo is still used (and copied), so the result is the same map either way.
    const again = buildHeightmap(open, { remember: false });
    expect(again).toEqual(openMap);
    again.fill(0);
    expect(buildHeightmap(open)).toEqual(openMap);
    expect(__rememberedBaseKey()).toBe('21:mesa');
  });
  it('buildHeightmap follows a shape change after a cached build', () => {
    const strokes: BrushStroke[] = [{ mode: 'raise', radius: 14, strength: 0.6, points: [120, 120, 124, 122] }];
    const plain = { seed: 4242, preset: 'mesa' as const, strokes, shape: DEFAULT_SHAPE };
    const first = buildHeightmap(plain);
    expect(__rememberedShapedKey()).toBe('4242:mesa:1:0:0:1');
    const shape = { ...DEFAULT_SHAPE, terraces: 6 };
    const terraced = buildHeightmap({ ...plain, shape });
    const expected = generateBase(4242, 'mesa', shape);
    for (const s of strokes) applyStroke(expected, s);
    expect(terraced).toEqual(expected);
    expect(terraced).not.toEqual(first);
    expect(__rememberedBaseKey()).toBe('4242:mesa');
    expect(__rememberedShapedKey()).toBe('4242:mesa:1:0:6:1');
    // Back to the default shape: the first map again, element for element.
    expect(buildHeightmap(plain)).toEqual(first);
  });

  it('remember: false leaves both memos in place', () => {
    const open = { ...DEFAULT_SCENE.terrain, seed: 77, preset: 'peaks' as const, shape: { ...DEFAULT_SHAPE, roughness: 1.4 } };
    const map = buildHeightmap(open);
    expect(__rememberedShapedKey()).toBe('77:peaks:1.4:0:0:1');
    const sample = { ...open, shape: { ...DEFAULT_SHAPE, terraces: 4 } };
    expect(buildHeightmap(sample, { remember: false })).toEqual(generateBase(77, 'peaks', sample.shape));
    buildHeightmap({ ...open, seed: 78 }, { remember: false });
    expect(__rememberedBaseKey()).toBe('77:peaks');
    expect(__rememberedShapedKey()).toBe('77:peaks:1.4:0:0:1');
    expect(buildHeightmap(open, { remember: false })).toEqual(map);
  });
});
