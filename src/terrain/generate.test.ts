import { timingLimit } from '../testTiming';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { HEIGHT_SCALE, HEIGHTMAP_SIZE, WORLD_HALF } from '../scene/constants';
import { TERRAIN_PRESET_IDS, type TerrainPresetId } from '../scene/types';
import { generateBase } from './generate';
import { sampleHeight } from './heightfield';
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

  it("returns 256² finite heights in [0, 1] that span the preset's relief", () => {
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
        const { relief, talus } = TERRAIN_PRESETS[preset];
        // Slumping to the angle of repose can only lower the highest crest a little.
        return lo === 0 && (talus === undefined ? hi === Math.fround(relief) : hi <= Math.fround(relief) && hi > 0.85 * relief);
      }),
      { numRuns: 20 },
    );
  });

  it('builds Dunes as a low sand sea: gentle slopes, no crest high enough for any snow or peak band', () => {
    const { relief, talus } = TERRAIN_PRESETS.dunes;
    expect(talus).toBeDefined();
    // Steepest slope the shader can see, as 1 - normal.y with its 1.25-texel central differences.
    const texelWorld = (2 * WORLD_HALF) / N;
    let steepest = 0;
    for (const seed of [1, 7, 42, 1234, 2718, 9001, 0xdeadbeef]) {
      const h = generateBase(seed, 'dunes');
      let hi = 0;
      let ridges = 0;
      for (let y = 2; y < N - 2; y++) {
        for (let x = 2; x < N - 2; x++) {
          const i = y * N + x;
          hi = Math.max(hi, h[i]);
          const e = 1.25 / N;
          const u = (x + 0.5) / N;
          const v = (y + 0.5) / N;
          const gx = (sampleHeight(h, u + e, v) - sampleHeight(h, u - e, v)) * HEIGHT_SCALE;
          const gz = (sampleHeight(h, u, v + e) - sampleHeight(h, u, v - e)) * HEIGHT_SCALE;
          const run = 2 * 1.25 * texelWorld;
          steepest = Math.max(steepest, 1 - run / Math.hypot(gx, run, gz));
          // A crest texel: higher than both neighbours along x or along y by a visible step.
          if ((h[i] > h[i - 2] + 0.004 && h[i] > h[i + 2] + 0.004) || (h[i] > h[i - 2 * N] + 0.004 && h[i] > h[i + 2 * N] + 0.004)) ridges++;
        }
      }
      expect(hi, `seed ${seed}`).toBeLessThanOrEqual(Math.fround(relief));
      expect(hi, `seed ${seed}`).toBeLessThan(0.2); // tundra's drifted snow starts above 0.24 (plus noise)
      expect(ridges / (N * N), `seed ${seed}: a field of ridges, not one mound`).toBeGreaterThan(0.01);
    }
    // About 30 degrees, sand's angle of repose; every material's cliff band starts above 0.2.
    expect(steepest).toBeLessThan(0.16);
  });

  it('gives different terrain for different seeds', () => {
    for (const preset of TERRAIN_PRESET_IDS) {
      const a = generateBase(1, preset);
      const b = generateBase(2, preset);
      let diff = 0;
      for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i]);
      // Relative to the preset's relief: a low sand sea differs by less in absolute terms.
      expect(diff / a.length / TERRAIN_PRESETS[preset].relief, preset).toBeGreaterThan(0.02);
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

  // The budget is 50 ms per preset on the dev machine (measured alone: 14-37 ms, fastest of
  // seven). A wall-clock assertion shares the CPU with the other test files running in
  // parallel, so this guards against regressions with 2x headroom; the log shows the real cost.
  it('generates every preset fast enough for the 50 ms budget (fastest of seven interleaved runs)', () => {
    const best: Record<string, number> = Object.fromEntries(TERRAIN_PRESET_IDS.map((id) => [id, Infinity]));
    for (const id of TERRAIN_PRESET_IDS) generateBase(77, id); // warm up the JIT
    for (let round = 0; round < 7; round++) {
      for (const id of TERRAIN_PRESET_IDS) {
        const t0 = performance.now();
        generateBase(1234 + round, id);
        best[id] = Math.min(best[id], performance.now() - t0);
      }
    }
    const times = Object.fromEntries(Object.entries(best).map(([id, ms]) => [id, Math.round(ms * 10) / 10]));
    console.log(`[terrain] generateBase, fastest of 7 (ms): ${JSON.stringify(times)}`);
    for (const id of TERRAIN_PRESET_IDS) expect(best[id], id).toBeLessThan(timingLimit(100));
  }, 30_000);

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
