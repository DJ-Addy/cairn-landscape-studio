/**
 * The toolbox a preset recipe gets for one seed: independent noise channels, seeded random
 * numbers and cheap per-texel images of slow-varying fields such as domain warps.
 */
import { HEIGHTMAP_SIZE } from '../scene/constants';
import { createSimplex2D, type Noise2D } from './noise';
import { deriveSeed, mulberry32, type Rng } from './prng';

/** A smooth scalar field over map coordinates u, v in [0, 1]. */
export type Field = (u: number, v: number) => number;

/**
 * A height field evaluated once per texel: u, v are the texel centre and i = y * N + x its
 * index, for reading per-texel images made by NoiseKit.coarse.
 */
export type TexelField = (u: number, v: number, i: number) => number;

export interface NoiseKit {
  readonly seed: number;
  /** Seeded random numbers, for per-seed choices such as a wind direction. */
  readonly rng: Rng;
  /** Independent noise channel k (same seed and k => same noise). */
  noise(k: number): Noise2D;
  /**
   * Evaluates `field` on a coarse res x res grid over [0, 1]² and upsamples it to one value per
   * texel (index y * N + x). For low-frequency inputs (warps, envelopes) this is many times
   * cheaper than evaluating per texel, and indistinguishable.
   */
  coarse(field: Field, res?: number): Float64Array;
}

export function createNoiseKit(seed: number): NoiseKit {
  const channels = new Map<number, Noise2D>();
  return {
    seed,
    rng: mulberry32(deriveSeed(seed, 0x5eed)),
    noise(k: number): Noise2D {
      let n = channels.get(k);
      if (!n) {
        n = createSimplex2D(deriveSeed(seed, k));
        channels.set(k, n);
      }
      return n;
    },
    coarse(field: Field, res = 65): Float64Array {
      return upsample(field, Math.max(4, Math.floor(res)), HEIGHTMAP_SIZE);
    },
  };
}

/**
 * Samples `field` on a res² grid (plus one padding node per side) and resamples it to n² texel
 * centres with separable Catmull-Rom interpolation. Catmull-Rom rather than bilinear because a
 * bilinearly interpolated warp has kinks on every grid line, which the ray tracer's normals
 * would show as faint grid lines.
 */
function upsample(field: Field, res: number, n: number): Float64Array {
  const last = res - 1;
  const w = res + 2;
  const grid = new Float64Array(w * w);
  for (let j = 0; j < w; j++) {
    for (let i = 0; i < w; i++) grid[j * w + i] = field((i - 1) / last, (j - 1) / last);
  }
  // Per output coordinate: index of the first of 4 grid nodes, and their 4 weights.
  const base = new Int32Array(n);
  const wts = new Float64Array(4 * n);
  for (let x = 0; x < n; x++) {
    const g = ((x + 0.5) / n) * last;
    const k = Math.min(last - 1, Math.floor(g));
    const t = g - k;
    const t2 = t * t;
    const t3 = t2 * t;
    base[x] = k; // node k - 1 in grid terms sits at padded index k
    wts[4 * x] = 0.5 * (-t3 + 2 * t2 - t);
    wts[4 * x + 1] = 0.5 * (3 * t3 - 5 * t2 + 2);
    wts[4 * x + 2] = 0.5 * (-3 * t3 + 4 * t2 + t);
    wts[4 * x + 3] = 0.5 * (t3 - t2);
  }
  // Pass 1: along x, for every grid row.
  const rows = new Float64Array(w * n);
  for (let j = 0; j < w; j++) {
    const src = j * w;
    const dst = j * n;
    for (let x = 0; x < n; x++) {
      const s = src + base[x];
      const q = 4 * x;
      rows[dst + x] = wts[q] * grid[s] + wts[q + 1] * grid[s + 1] + wts[q + 2] * grid[s + 2] + wts[q + 3] * grid[s + 3];
    }
  }
  // Pass 2: along y.
  const out = new Float64Array(n * n);
  for (let y = 0; y < n; y++) {
    const s = base[y] * n;
    const q = 4 * y;
    const a = wts[q];
    const b = wts[q + 1];
    const c = wts[q + 2];
    const d = wts[q + 3];
    const dst = y * n;
    for (let x = 0; x < n; x++) {
      out[dst + x] = a * rows[s + x] + b * rows[s + n + x] + c * rows[s + 2 * n + x] + d * rows[s + 3 * n + x];
    }
  }
  return out;
}
