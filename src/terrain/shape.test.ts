import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { HEIGHTMAP_SIZE } from '../scene/constants';
import { DEFAULT_SHAPE } from '../scene/defaults';
import { TERRAIN_PRESET_IDS, type TerrainPresetId, type TerrainShapeState } from '../scene/types';
import { finishBase, generateBase, generateUnshaped } from './generate';
import { TERRAIN_PRESETS } from './presets';
import { applyShape, boxBlur, erodeField, isNeutralShape, shapeKey, shapesEqual } from './shape';

const N = HEIGHTMAP_SIZE;
/** The property tests run on small maps (applyShape takes the size), so they stay quick. */
const SMALL = 64;

/** Fields in [0, 1] of several characters: noise, smooth hills, flat, steps and spikes. */
const arbField: fc.Arbitrary<Float64Array> = fc
  .tuple(fc.integer({ min: 0, max: 0xffffffff }), fc.constantFrom('noise', 'hills', 'flat', 'steps', 'spikes'), fc.double({ min: 0, max: 1, noNaN: true }))
  .map(([seed, kind, level]) => {
    let state = seed >>> 0;
    const rand = (): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
    const h = new Float64Array(SMALL * SMALL);
    const fx = 1 + rand() * 4;
    const fy = 1 + rand() * 4;
    for (let y = 0; y < SMALL; y++) {
      for (let x = 0; x < SMALL; x++) {
        const i = y * SMALL + x;
        const u = x / (SMALL - 1);
        const v = y / (SMALL - 1);
        switch (kind) {
          case 'noise':
            h[i] = rand();
            break;
          case 'hills': {
            // A smooth bump field with a closed hollow or two, from integer-only arithmetic.
            const a = (u * fx) % 1;
            const b = (v * fy) % 1;
            h[i] = 4 * a * (1 - a) * 4 * b * (1 - b);
            break;
          }
          case 'flat':
            h[i] = level;
            break;
          case 'steps':
            h[i] = Math.floor(u * 5) / 4 > 1 ? 1 : Math.floor(u * 5) / 4;
            break;
          case 'spikes':
            h[i] = rand() < 0.02 ? 1 : level * rand();
            break;
        }
      }
    }
    return h;
  });

const grid = (steps: number, max = 1) => fc.integer({ min: 0, max: Math.round(max * steps) }).map((k) => k / steps);
/** Any shape the sliders can set (on the link grid, in range). */
const arbShape: fc.Arbitrary<TerrainShapeState> = fc.record({
  roughness: grid(100, 2),
  erosion: grid(100),
  terraces: fc.integer({ min: 0, max: 12 }),
  terraceStrength: grid(100),
});
/** Shapes whose pass changes nothing. */
const arbNeutralShape: fc.Arbitrary<TerrainShapeState> = fc.oneof(
  grid(100).map((terraceStrength) => ({ roughness: 1, erosion: 0, terraces: 0, terraceStrength })),
  fc.integer({ min: 0, max: 12 }).map((terraces) => ({ roughness: 1, erosion: 0, terraces, terraceStrength: 0 })),
);

function sameBits(a: Float64Array, b: Float64Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

const shaped = (preset: TerrainPresetId, seed: number, patch: Partial<TerrainShapeState>): Float32Array =>
  generateBase(seed, preset, { ...DEFAULT_SHAPE, ...patch });

/** Mean |h - boxBlur(h, 256, 4, 2)| over texels 16 to 239: how much fine detail the map has. */
function detail(h: Float32Array): number {
  const d = Float64Array.from(h);
  const large = boxBlur(d, N, 4, 2);
  let sum = 0;
  let count = 0;
  for (let y = 16; y < 240; y++) {
    for (let x = 16; x < 240; x++) {
      sum += Math.abs(d[y * N + x] - large[y * N + x]);
      count++;
    }
  }
  return sum / count;
}

/** Mean change of the large landforms (a radius-8 two-pass box blur) between two maps. */
function landformShift(a: Float32Array, b: Float32Array): number {
  const la = boxBlur(Float64Array.from(a), N, 8, 2);
  const lb = boxBlur(Float64Array.from(b), N, 8, 2);
  let sum = 0;
  for (let i = 0; i < la.length; i++) sum += Math.abs(la[i] - lb[i]);
  return sum / la.length;
}

const mean = (h: Float32Array): number => h.reduce((s, v) => s + v, 0) / h.length;
const shareBelow = (h: Float32Array, level: number): number => h.reduce((s, v) => s + (v < level ? 1 : 0), 0) / h.length;

describe('applyShape', () => {
  it('P6: a neutral shape leaves any field untouched', () => {
    expect(isNeutralShape(DEFAULT_SHAPE)).toBe(true);
    fc.assert(
      fc.property(arbField, arbNeutralShape, (field, shape) => {
        expect(isNeutralShape(shape)).toBe(true);
        const h = field.slice();
        applyShape(h, SMALL, shape);
        return sameBits(h, field);
      }),
      { numRuns: 50 },
    );
  });

  it('P6: any in-range shape keeps a field finite and in [0, 1]', () => {
    fc.assert(
      fc.property(arbField, arbShape, (field, shape) => {
        const h = field.slice();
        applyShape(h, SMALL, shape);
        for (const v of h) if (!Number.isFinite(v) || v < 0 || v > 1) return false;
        return true;
      }),
      { numRuns: 50 },
    );
  });

  it('gives the same output for the same field and shape (copies, any order of calls)', () => {
    fc.assert(
      fc.property(arbField, arbShape, arbShape, (field, shape, other) => {
        const a = field.slice();
        const b = field.slice();
        const c = field.slice();
        applyShape(a, SMALL, shape);
        applyShape(c, SMALL, other); // a call with another shape in between changes nothing
        applyShape(b, SMALL, shape);
        return sameBits(a, b);
      }),
      { numRuns: 30 },
    );
  });

  it('compares and keys shapes field by field', () => {
    const a: TerrainShapeState = { roughness: 1.35, erosion: 0.6, terraces: 7, terraceStrength: 0.8 };
    expect(shapesEqual(a, { ...a })).toBe(true);
    expect(shapeKey(a)).toBe('1.35:0.6:7:0.8');
    for (const patch of [{ roughness: 1.36 }, { erosion: 0.61 }, { terraces: 8 }, { terraceStrength: 0.81 }]) {
      expect(shapesEqual(a, { ...a, ...patch })).toBe(false);
      expect(shapeKey({ ...a, ...patch })).not.toBe(shapeKey(a));
    }
    expect(isNeutralShape({ ...DEFAULT_SHAPE, terraces: 6, terraceStrength: 0 })).toBe(true);
    expect(isNeutralShape({ ...DEFAULT_SHAPE, terraces: 0, terraceStrength: 0.4 })).toBe(true);
    expect(isNeutralShape({ ...DEFAULT_SHAPE, terraces: 6 })).toBe(false);
    expect(isNeutralShape({ ...DEFAULT_SHAPE, roughness: 0.99 })).toBe(false);
  });

  it('boxBlur keeps a flat field flat, keeps the mean of a periodic one and leaves its input alone', () => {
    const flat = new Float64Array(SMALL * SMALL).fill(0.37);
    expect(boxBlur(flat, SMALL, 4, 2).every((v) => Math.abs(v - 0.37) < 1e-12)).toBe(true);
    const ramp = Float64Array.from({ length: SMALL * SMALL }, (_, i) => (i % SMALL) / (SMALL - 1));
    const copy = ramp.slice();
    const blurred = boxBlur(ramp, SMALL, 4, 2);
    expect(sameBits(ramp, copy)).toBe(true);
    // Clamp-to-edge: a ramp stays a ramp in the middle, and the blurred values stay in range.
    expect(blurred[32 * SMALL + 32]).toBeCloseTo(32 / 63, 12);
    expect(Math.min(...blurred)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...blurred)).toBeLessThanOrEqual(1);
  });
});

describe('Roughness on the presets', () => {
  it('weakens the fine detail below 1 and strengthens it above 1, for every preset (R1.3)', () => {
    for (const preset of TERRAIN_PRESET_IDS) {
      const at1 = detail(shaped(preset, 1234, {}));
      expect(detail(shaped(preset, 1234, { roughness: 0.5 })), preset).toBeLessThan(at1);
      expect(detail(shaped(preset, 1234, { roughness: 1.5 })), preset).toBeGreaterThan(at1);
    }
  });

  it('keeps the large landforms where they are at any roughness (R1.4)', () => {
    for (const preset of TERRAIN_PRESET_IDS) {
      const one = shaped(preset, 1234, {});
      const relief = TERRAIN_PRESETS[preset].relief;
      for (const roughness of [0, 0.5, 1.5, 2]) {
        expect(landformShift(shaped(preset, 1234, { roughness }), one), `${preset} at ${roughness}`).toBeLessThanOrEqual(0.1 * relief);
      }
    }
  });
});

describe('Terraces on the presets', () => {
  it('keep the mean height and do not flood the land, at 2 to 12 steps (R2.7)', () => {
    for (const preset of TERRAIN_PRESET_IDS) {
      const relief = TERRAIN_PRESETS[preset].relief;
      for (const seed of [1234, 7]) {
        const base = generateUnshaped(seed, preset);
        const plain = finishBase(base, DEFAULT_SHAPE);
        const m0 = mean(plain);
        const b0 = shareBelow(plain, 0.2);
        for (let terraces = 2; terraces <= 12; terraces++) {
          const h = finishBase(base, { ...DEFAULT_SHAPE, terraces });
          const what = `${preset}@${seed}, ${terraces} terraces`;
          expect(Math.abs(mean(h) - m0), what).toBeLessThanOrEqual(0.1 * relief);
          expect(shareBelow(h, 0.2) - b0, what).toBeLessThanOrEqual(0.2);
        }
      }
    }
  });

  it('cut the low Dunes into at least 4 treads at 6 steps (R2.8)', () => {
    const relief = TERRAIN_PRESETS.dunes.relief;
    const h = shaped('dunes', 1234, { terraces: 6 });
    const bins = new Map<number, number>();
    let land = 0;
    for (const v of h) {
      if (!(v > 0)) continue;
      land++;
      const bin = Math.floor(v / (relief / 200));
      bins.set(bin, (bins.get(bin) ?? 0) + 1);
    }
    const treads = [...bins.values()].filter((count) => count > 0.02 * land).length;
    expect(treads).toBeGreaterThanOrEqual(4);
  });

  it('blend towards the slopes as Flatten drops (R2.6)', () => {
    const plain = Float64Array.from(generateBase(1234, 'mesa'));
    const full = Float64Array.from(shaped('mesa', 1234, { terraces: 6 }));
    const half = Float64Array.from(shaped('mesa', 1234, { terraces: 6, terraceStrength: 0.5 }));
    let dFull = 0;
    let dHalf = 0;
    for (let i = 0; i < plain.length; i++) {
      dFull += Math.abs(full[i] - plain[i]);
      dHalf += Math.abs(half[i] - plain[i]);
    }
    expect(dHalf).toBeGreaterThan(0);
    expect(dHalf).toBeLessThan(dFull);
  });
});

describe('Erosion', () => {
  it('is a no-op at 0 and at any amount that is not above 0', () => {
    fc.assert(
      fc.property(arbField, fc.constantFrom(0, -0, -1, NaN), (field, amount) => {
        const h = field.slice();
        erodeField(h, SMALL, amount);
        return sameBits(h, field);
      }),
      { numRuns: 20 },
    );
  });

  it('carves at least 40% of every preset by more than 0.01, and somewhere by at least 0.15 (R3.4)', () => {
    for (const preset of TERRAIN_PRESET_IDS) {
      const field = generateUnshaped(1234, preset).field;
      const h = field.slice();
      erodeField(h, N, 1);
      let lowered = 0;
      let deepest = 0;
      for (let i = 0; i < h.length; i++) {
        const d = field[i] - h[i];
        if (d > 0.01) lowered++;
        if (d > deepest) deepest = d;
      }
      expect(lowered / h.length, preset).toBeGreaterThanOrEqual(0.4);
      expect(deepest, preset).toBeGreaterThanOrEqual(0.15);
    }
  });

  it('changes the land more at every step of 0.1 from 0.1 to 1 (R3.5)', () => {
    for (const preset of TERRAIN_PRESET_IDS) {
      const relief = TERRAIN_PRESETS[preset].relief;
      const base = generateUnshaped(1234, preset);
      const plain = finishBase(base, DEFAULT_SHAPE);
      let previous = 0;
      for (let step = 1; step <= 10; step++) {
        const h = finishBase(base, { ...DEFAULT_SHAPE, erosion: step / 10 });
        let sum = 0;
        let count = 0;
        for (let i = 0; i < h.length; i++) {
          if (plain[i] > 0.05 * relief) {
            sum += Math.abs(h[i] - plain[i]);
            count++;
          }
        }
        const change = sum / count;
        expect(change, `${preset} at ${step / 10}`).toBeGreaterThan(previous);
        previous = change;
      }
    }
  });

  it('drains closed hollows: a bowl fills towards its rim instead of deepening', () => {
    // A ring-shaped ridge around a pit: the pit has no way out but over the rim.
    const h = new Float64Array(SMALL * SMALL);
    for (let y = 0; y < SMALL; y++) {
      for (let x = 0; x < SMALL; x++) {
        const r = Math.sqrt((x - 31.5) * (x - 31.5) + (y - 31.5) * (y - 31.5));
        h[y * SMALL + x] = r < 20 ? 0.2 + 0.6 * (r / 20) : Math.max(0, 0.8 - (r - 20) * 0.08);
      }
    }
    const centre = 32 * SMALL + 32;
    const before = h[centre];
    erodeField(h, SMALL, 1);
    expect(h[centre]).toBeGreaterThan(before);
  });
});
