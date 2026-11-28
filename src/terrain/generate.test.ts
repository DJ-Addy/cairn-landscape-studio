import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { HEIGHTMAP_SIZE } from '../scene/constants';
import { TERRAIN_PRESET_IDS, type TerrainPresetId } from '../scene/types';
import { generateBase } from './generate';
import { TERRAIN_PRESETS } from './presets';

const N = HEIGHTMAP_SIZE;
const seedArb = fc.integer({ min: 0, max: 0xffffffff });
const presetArb = fc.constantFrom(...TERRAIN_PRESET_IDS);

function identical(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

describe('generateBase', () => {
  it('P2: same seed and preset give the same heightmap', () => {
    fc.assert(
      fc.property(seedArb, presetArb, (seed, preset) => identical(generateBase(seed, preset), generateBase(seed, preset))),
      { numRuns: 15 },
    );
  });

  it('returns 256² finite heights normalized to the full [0, 1] range', () => {
    fc.assert(
      fc.property(seedArb, presetArb, (seed, preset) => {
        const h = generateBase(seed, preset);
        expect(h).toBeInstanceOf(Float32Array);
        expect(h.length).toBe(N * N);
        let lo = Infinity;
        let hi = -Infinity;
        for (const v of h) {
          if (!Number.isFinite(v) || v < 0 || v > 1) return false;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        return lo === 0 && hi === 1;
      }),
      { numRuns: 20 },
    );
  });

  it('gives different terrain for different seeds', () => {
    for (const preset of TERRAIN_PRESET_IDS) {
      const a = generateBase(1, preset);
      const b = generateBase(2, preset);
      let diff = 0;
      for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i]);
      expect(diff / a.length, preset).toBeGreaterThan(0.02);
    }
  });

  it('gives each preset its own character for the same seed', () => {
    const maps = TERRAIN_PRESET_IDS.map((p) => generateBase(7, p));
    for (let i = 0; i < maps.length; i++) {
      for (let j = i + 1; j < maps.length; j++) expect(identical(maps[i], maps[j])).toBe(false);
    }
  });

  it('eases every preset down to the ground plane at the border', () => {
    fc.assert(
      fc.property(seedArb, presetArb, (seed, preset) => {
        const h = generateBase(seed, preset);
        for (let k = 0; k < N; k++) {
          // The outermost two rings of texels sit exactly on the ground plane.
          for (const [x, y] of [
            [k, 0],
            [k, 1],
            [k, N - 1],
            [k, N - 2],
            [0, k],
            [1, k],
            [N - 1, k],
            [N - 2, k],
          ]) {
            if (h[y * N + x] !== 0) return false;
          }
        }
        // Within the outer 4% the terrain is still low; the soft edge spans ~8-12% of the map.
        const band = Math.round(N * 0.04);
        for (let y = 0; y < N; y++) {
          for (let x = 0; x < N; x++) {
            const d = Math.min(x, y, N - 1 - x, N - 1 - y);
            if (d < band && h[y * N + x] > 0.3) return false;
          }
        }
        return true;
      }),
      { numRuns: 15 },
    );
  });

  it('leaves a scatter of islands when the archipelago is flooded to 0.25', () => {
    for (const seed of [1, 42, 2718, 99999]) {
      const h = generateBase(seed, 'archipelago');
      let above = 0;
      for (const v of h) if (v > 0.25) above++;
      const fraction = above / h.length;
      expect(fraction, `seed ${seed}`).toBeGreaterThan(0.05);
      expect(fraction, `seed ${seed}`).toBeLessThan(0.4);
    }
  });

  it('treats any number as a uint32 seed and never yields NaN', () => {
    expect(identical(generateBase(-1, 'dunes'), generateBase(0xffffffff, 'dunes'))).toBe(true);
    expect(identical(generateBase(12.9, 'dunes'), generateBase(12, 'dunes'))).toBe(true);
    for (const seed of [NaN, Infinity, -Infinity]) {
      expect(generateBase(seed, 'mesa').every((v) => Number.isFinite(v))).toBe(true);
    }
  });

  it('falls back to a valid map for an unknown preset id', () => {
    const h = generateBase(3, 'nope' as TerrainPresetId);
    expect(identical(h, generateBase(3, 'peaks'))).toBe(true);
  });

  it('labels and describes every preset', () => {
    expect(Object.keys(TERRAIN_PRESETS).sort()).toEqual([...TERRAIN_PRESET_IDS].sort());
    for (const id of TERRAIN_PRESET_IDS) {
      const def = TERRAIN_PRESETS[id];
      expect(def.id).toBe(id);
      expect(def.label.length).toBeGreaterThan(0);
      expect(def.description.length).toBeGreaterThan(10);
    }
    expect(TERRAIN_PRESET_IDS.map((id) => TERRAIN_PRESETS[id].label)).toEqual([
      'Peaks',
      'Mesa',
      'Dunes',
      'Archipelago',
      'Canyon',
    ]);
  });
});
