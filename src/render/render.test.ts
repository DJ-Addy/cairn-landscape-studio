import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { assembleShader, toHalf } from './gl';
import { jitter } from './finalJob';
import { buildSceneUniforms } from './uniforms';
import { DEFAULT_SCENE } from '../scene/defaults';
import { MATERIAL_IDS, SKY_PRESET_IDS } from '../scene/types';
import { SKY_PRESETS } from '../sky/presets';
import { MATERIALS } from '../materials/materials';

/** Reference half -> float decode. */
function fromHalf(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const m = h & 0x3ff;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}

describe('render helpers', () => {
  it('toHalf encodes known values', () => {
    expect(toHalf(0)).toBe(0);
    expect(toHalf(1)).toBe(0x3c00);
    expect(toHalf(0.5)).toBe(0x3800);
    expect(toHalf(65504)).toBe(0x7bff);
    expect(toHalf(1e9)).toBe(0x7bff);
  });

  it('toHalf round-trips heights in [0, 1] within half precision', () => {
    fc.assert(
      fc.property(fc.float({ min: 0, max: 1, noNaN: true }), (x) => {
        const back = fromHalf(toHalf(x));
        expect(Math.abs(back - x)).toBeLessThanOrEqual(Math.max(x * 2 ** -11, 2 ** -25));
      }),
    );
  });

  it('assembleShader maps lines back to their chunks', () => {
    const src = assembleShader([
      { name: 'a', code: 'one\ntwo\n' },
      { name: 'b', code: 'three' },
    ]);
    expect(src.code).toBe('one\ntwo\nthree\n');
    expect(src.chunks).toEqual([
      { name: 'a', firstLine: 1, lines: 2 },
      { name: 'b', firstLine: 3, lines: 1 },
    ]);
  });

  it('jitter starts at the pixel centre and stays inside the pixel', () => {
    expect(jitter(0)).toEqual([0.5, 0.5]);
    for (let s = 1; s < 256; s++) {
      const [x, y] = jitter(s);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(1);
    }
  });

  it('builds finite uniforms for every sky, material, sun and haze', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...SKY_PRESET_IDS),
        fc.constantFrom(...MATERIAL_IDS),
        fc.double({ min: 0, max: 359.99, noNaN: true }),
        fc.double({ min: -4, max: 89, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (sky, mat, az, el, haze) => {
          const u = buildSceneUniforms({
            ...DEFAULT_SCENE,
            sky: { preset: sky, sun: { azimuth: az, elevation: el }, haze },
            material: { id: mat },
          });
          for (const v of Object.values(u)) {
            const arr = typeof v === 'number' ? [v] : Array.from(v as ArrayLike<number>);
            for (const x of arr) expect(Number.isFinite(x)).toBe(true);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('every preset and material has the label the UI shows and a swatch', () => {
    expect(SKY_PRESET_IDS.map((id) => SKY_PRESETS[id].label)).toEqual(['Clear', 'Dusk', 'Storm', 'Blood Moon']);
    expect(MATERIAL_IDS.map((id) => MATERIALS[id].label)).toEqual(['Alpine', 'Sandstone', 'Basalt', 'Tundra', 'Moonstone']);
    for (const id of SKY_PRESET_IDS) expect(SKY_PRESETS[id].swatch).toMatch(/gradient\(/);
    for (const id of MATERIAL_IDS) expect(MATERIALS[id].swatch).toMatch(/radial-gradient\(/);
  });
});
