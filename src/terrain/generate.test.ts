import { timingLimit } from '../testTiming';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { HEIGHT_SCALE, HEIGHTMAP_SIZE, WORLD_HALF } from '../scene/constants';
import { DEFAULT_SHAPE } from '../scene/defaults';
import { TERRAIN_PRESET_IDS, type TerrainPresetId, type TerrainShapeState } from '../scene/types';
import { finishBase, generateBase, generateUnshaped } from './generate';
import { sampleHeight } from './heightfield';
import { TERRAIN_PRESETS } from './presets';

const N = HEIGHTMAP_SIZE;
const seedArb = fc.integer({ min: 0, max: 0xffffffff });
const presetArb = fc.constantFrom(...TERRAIN_PRESET_IDS);
const onGrid = (steps: number, max = 1) => fc.integer({ min: 0, max: Math.round(max * steps) }).map((k) => k / steps);
/** Any shape the Shape sliders can set: in range and on the link grid. */
const shapeArb: fc.Arbitrary<TerrainShapeState> = fc.record({
  roughness: onGrid(100, 2),
  erosion: onGrid(100),
  terraces: fc.integer({ min: 0, max: 12 }),
  terraceStrength: onGrid(100),
});
/** Every Shape control at its maximum: the costliest pass. */
const MAX_SHAPE: TerrainShapeState = { roughness: 2, erosion: 1, terraces: 12, terraceStrength: 1 };

function identical(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

/** FNV-1a 32-bit over the little-endian bytes of the array, as 8 hex digits. */
function terrainChecksum(h: Float32Array): string {
  const bytes = new Uint8Array(h.buffer, h.byteOffset, h.byteLength);
  let x = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    x ^= bytes[i];
    x = Math.imul(x, 0x01000193) >>> 0;
  }
  return x.toString(16).padStart(8, '0');
}

/**
 * generateBase as it was before terrain shaping existed (captured from that code on Nov 28 and
 * again on Nov 29, terrain-shaping task 1.1). A neutral shape must reproduce these exactly, so
 * every link shared before the feature opens on the same terrain. Never update these values:
 * fix the generator instead.
 */
const PINNED: Record<string, string> = {
  'peaks@1234': 'b9fb2de9',
  'mesa@1234': 'e71b1c15',
  'dunes@1234': 'c641268e',
  'archipelago@1234': '69b6b189',
  'canyon@1234': '7e290370',
  'peaks@918273645': '12f025bf',
  'mesa@918273645': '166ca139',
  'dunes@918273645': 'f58820de',
  'archipelago@918273645': 'f5bfe83b',
  'canyon@918273645': 'b360bafe',
};

describe('generateBase', () => {
  it('P6: generateBase is pinned for every preset at seeds 1234 and 918273645', () => {
    for (const seed of [1234, 918273645]) {
      for (const preset of TERRAIN_PRESET_IDS) {
        expect(terrainChecksum(generateBase(seed, preset)), `${preset}@${seed}`).toBe(PINNED[`${preset}@${seed}`]);
        // The neutral shape is the same terrain, through the cached-base path too.
        expect(terrainChecksum(generateBase(seed, preset, DEFAULT_SHAPE)), `${preset}@${seed}`).toBe(PINNED[`${preset}@${seed}`]);
        const neutral = { roughness: 1, erosion: 0, terraces: 5, terraceStrength: 0 };
        expect(terrainChecksum(finishBase(generateUnshaped(seed, preset), neutral)), `${preset}@${seed}`).toBe(PINNED[`${preset}@${seed}`]);
      }
    }
  });

  it('P2: same seed, preset and shape give the same heightmap', () => {
    fc.assert(
      fc.property(seedArb, presetArb, shapeArb, (seed, preset, shape) => {
        const base = generateUnshaped(seed, preset);
        const a = finishBase(base, shape);
        finishBase(base, MAX_SHAPE); // the cached base is never changed by a pass
        return identical(a, finishBase(base, shape)) && identical(a, generateBase(seed, preset, shape));
      }),
      { numRuns: 8 },
    );
  });

  it("keeps every shaped map in [0, 1] on the preset's relief (R7.5)", () => {
    fc.assert(
      fc.property(seedArb, presetArb, shapeArb, (seed, preset, shape) => {
        const h = generateBase(seed, preset, shape);
        let lo = Infinity;
        let hi = -Infinity;
        for (const v of h) {
          if (!Number.isFinite(v) || v < 0 || v > 1) return false;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        const { relief, talus } = TERRAIN_PRESETS[preset];
        // Slumping can cut a terraced Dunes crest well below its relief; the others land on it exactly.
        return lo === 0 && (talus === undefined ? hi === Math.fround(relief) : hi <= Math.fround(relief) && hi > 0);
      }),
      { numRuns: 8 },
    );
  });

  it('keeps the soft border under any shape (R7.5)', () => {
    const band = Math.round(N * 0.04);
    fc.assert(
      fc.property(seedArb, presetArb, shapeArb, (seed, preset, shape) => {
        const h = generateBase(seed, preset, shape);
        for (let y = 0; y < N; y++) {
          for (let x = 0; x < N; x++) {
            const d = Math.min(x, y, N - 1 - x, N - 1 - y);
            const v = h[y * N + x];
            if (d < 2 && v !== 0) return false;
            if (d < band && v > 0.3) return false;
          }
        }
        return true;
      }),
      { numRuns: 8 },
    );
  });

  it('shapes every preset within budget at maximum (fastest of seven)', () => {
    const finish: Record<string, number> = {};
    const full: Record<string, number> = {};
    for (const id of TERRAIN_PRESET_IDS) {
      const base = generateUnshaped(1234, id);
      finishBase(base, MAX_SHAPE); // warm up the JIT
      let bestFinish = Infinity;
      let bestFull = Infinity;
      for (let round = 0; round < 7; round++) {
        let t0 = performance.now();
        finishBase(base, MAX_SHAPE);
        bestFinish = Math.min(bestFinish, performance.now() - t0);
        t0 = performance.now();
        generateBase(1234 + round, id, MAX_SHAPE);
        bestFull = Math.min(bestFull, performance.now() - t0);
      }
      finish[id] = Math.round(bestFinish * 10) / 10;
      full[id] = Math.round(bestFull * 10) / 10;
    }
    console.log(`[terrain] finishBase at every Shape maximum, fastest of 7 (ms): ${JSON.stringify(finish)}`);
    console.log(`[terrain] generateBase at every Shape maximum, fastest of 7 (ms): ${JSON.stringify(full)}`);
    // Budgets 30 and 80 ms on the dev machine (R9.2, R9.3); 2x headroom for the shared CPU.
    for (const id of TERRAIN_PRESET_IDS) {
      expect(finish[id], id).toBeLessThan(timingLimit(60));
      expect(full[id], id).toBeLessThan(timingLimit(150));
    }
  }, 60_000);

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
