/**
 * 2D simplex noise (plain and with analytic derivatives) and the fractal sums built on it:
 * fBm, ridged multifractal and derivative-damped "eroded" fBm. Domain warping lives in presets.ts.
 *
 * Like prng.ts this sticks to exactly-rounded float ops (no Math.sin/exp/pow), so the same
 * seed gives bit-identical terrain in every browser. Each call to createSimplex2D builds its
 * own tables; nothing here holds module-level mutable state.
 */
import { mulberry32, randomUnit2 } from './prng';

/** Noise in roughly [-1, 1], zero on average, about one feature per unit. */
export type Noise2D = (x: number, y: number) => number;

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
/** Brings the kernel sum into about [-1, 1] for unit-length gradients (measured). */
const SIMPLEX_SCALE = 99;

interface SimplexTables {
  /** perm[k] for k in [0, 512). */
  perm: Int32Array;
  /** Gradient of perm[k], interleaved (x, y) at 2k, so a corner costs two lookups. */
  grad: Float64Array;
}

function buildTables(seed: number): SimplexTables {
  const rng = mulberry32(seed);
  const p = new Int32Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  const gradX = new Float64Array(256);
  const gradY = new Float64Array(256);
  for (let i = 0; i < 256; i++) [gradX[i], gradY[i]] = randomUnit2(rng);
  const perm = new Int32Array(512);
  const grad = new Float64Array(1024);
  for (let k = 0; k < 512; k++) {
    perm[k] = p[k & 255];
    grad[2 * k] = gradX[perm[k]];
    grad[2 * k + 1] = gradY[perm[k]];
  }
  return { perm, grad };
}

/** Seeded 2D simplex noise with 256 random unit gradients (more isotropic than the classic 12). */
export function createSimplex2D(seed: number): Noise2D {
  const { perm, grad } = buildTables(seed);
  return (x: number, y: number): number => {
    const s = (x + y) * F2;
    const xs = x + s;
    const ys = y + s;
    // Integer floor without Math.floor (measurably faster here; inputs stay far below 2^31).
    let i = xs | 0;
    if (xs < i) i--;
    let j = ys | 0;
    if (ys < j) j--;
    const t = (i + j) * G2;
    const x0 = x - i + t;
    const y0 = y - j + t;
    let i1 = 0;
    let j1 = 1;
    if (x0 > y0) {
      i1 = 1;
      j1 = 0;
    }
    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;
    const ii = i & 255;
    const jj = j & 255;
    let n = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) {
      const g = (ii + perm[jj]) << 1;
      t0 *= t0;
      n += t0 * t0 * (grad[g] * x0 + grad[g + 1] * y0);
    }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) {
      const g = (ii + i1 + perm[jj + j1]) << 1;
      t1 *= t1;
      n += t1 * t1 * (grad[g] * x1 + grad[g + 1] * y1);
    }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) {
      const g = (ii + 1 + perm[jj + 1]) << 1;
      t2 *= t2;
      n += t2 * t2 * (grad[g] * x2 + grad[g + 1] * y2);
    }
    return SIMPLEX_SCALE * n;
  };
}

/** Simplex noise that also reports its analytic gradient (in dx, dy) after each sample. */
export interface NoiseGrad2D {
  sample(x: number, y: number): number;
  dx: number;
  dy: number;
}

/** Same noise as createSimplex2D(seed), plus derivatives. */
export function createSimplexGrad2D(seed: number): NoiseGrad2D {
  const { perm, grad } = buildTables(seed);
  const out: NoiseGrad2D = {
    dx: 0,
    dy: 0,
    sample(x: number, y: number): number {
      const s = (x + y) * F2;
      const xs = x + s;
      const ys = y + s;
      let i = xs | 0;
      if (xs < i) i--;
      let j = ys | 0;
      if (ys < j) j--;
      const t = (i + j) * G2;
      const x0 = x - i + t;
      const y0 = y - j + t;
      let i1 = 0;
      let j1 = 1;
      if (x0 > y0) {
        i1 = 1;
        j1 = 0;
      }
      const ii = i & 255;
      const jj = j & 255;
      const x1 = x0 - i1 + G2;
      const y1 = y0 - j1 + G2;
      const x2 = x0 - 1 + 2 * G2;
      const y2 = y0 - 1 + 2 * G2;
      let n = 0;
      let dx = 0;
      let dy = 0;
      // Per corner: n += t^4 (g.d); its gradient is t^4 g - 8 t^3 (g.d) d.
      let t0 = 0.5 - x0 * x0 - y0 * y0;
      if (t0 > 0) {
        const g = (ii + perm[jj]) << 1;
        const gx = grad[g];
        const gy = grad[g + 1];
        const gd = gx * x0 + gy * y0;
        const t2 = t0 * t0;
        const k = 8 * t2 * t0 * gd;
        t0 = t2 * t2;
        n += t0 * gd;
        dx += t0 * gx - k * x0;
        dy += t0 * gy - k * y0;
      }
      let t1 = 0.5 - x1 * x1 - y1 * y1;
      if (t1 > 0) {
        const g = (ii + i1 + perm[jj + j1]) << 1;
        const gx = grad[g];
        const gy = grad[g + 1];
        const gd = gx * x1 + gy * y1;
        const t2 = t1 * t1;
        const k = 8 * t2 * t1 * gd;
        t1 = t2 * t2;
        n += t1 * gd;
        dx += t1 * gx - k * x1;
        dy += t1 * gy - k * y1;
      }
      let t2c = 0.5 - x2 * x2 - y2 * y2;
      if (t2c > 0) {
        const g = (ii + 1 + perm[jj + 1]) << 1;
        const gx = grad[g];
        const gy = grad[g + 1];
        const gd = gx * x2 + gy * y2;
        const t2 = t2c * t2c;
        const k = 8 * t2 * t2c * gd;
        t2c = t2 * t2;
        n += t2c * gd;
        dx += t2c * gx - k * x2;
        dy += t2c * gy - k * y2;
      }
      out.dx = SIMPLEX_SCALE * dx;
      out.dy = SIMPLEX_SCALE * dy;
      return SIMPLEX_SCALE * n;
    },
  };
  return out;
}

// Octave step: scale by 2 and rotate by atan(3/4) (a 3-4-5 triangle, so the constants are exact).
// The rotation stops octaves from lining up into grid-aligned artefacts.
const ROT_A = 1.6;
const ROT_B = 1.2;
// Shift per octave so all octaves do not share a zero at the origin.
const SHIFT_X = 17.31;
const SHIFT_Y = -9.17;

/** Fractal Brownian motion, normalized to about [-1, 1] by the sum of amplitudes. */
export function fbm(noise: Noise2D, x: number, y: number, octaves: number, gain = 0.5): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x, y);
    norm += amp;
    amp *= gain;
    const nx = ROT_A * x - ROT_B * y + SHIFT_X;
    y = ROT_B * x + ROT_A * y + SHIFT_Y;
    x = nx;
  }
  return sum / norm;
}

/**
 * Ridged multifractal (after Musgrave): sharp crests where the noise crosses zero, with fine
 * detail concentrated on the crests and smooth valley floors. Returns about [0, 1].
 * `sharpness` sets how strongly a crest in one octave lets detail through in the next.
 */
export function ridged(noise: Noise2D, x: number, y: number, octaves: number, sharpness = 2, gain = 0.5): number {
  let sum = 0;
  let norm = 0;
  let amp = 1;
  let weight = 1;
  for (let o = 0; o < octaves; o++) {
    let signal = 1 - Math.abs(noise(x, y));
    signal *= signal * weight;
    sum += signal * amp;
    norm += amp;
    weight = signal * sharpness;
    if (weight > 1) weight = 1;
    else if (weight < 0) weight = 0;
    amp *= gain;
    const nx = ROT_A * x - ROT_B * y + SHIFT_X;
    y = ROT_B * x + ROT_A * y + SHIFT_Y;
    x = nx;
  }
  return sum / norm;
}

/**
 * fBm whose octaves fade where the sum so far is steep (after Inigo Quilez's "eroded" terrain):
 * slopes stay clean while crests and valley floors gather detail, which reads like erosion.
 * `erosion` scales the damping. Returns about [-1, 1].
 */
export function erodedFbm(noise: NoiseGrad2D, x: number, y: number, octaves: number, gain = 0.5, erosion = 1): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let dx = 0;
  let dy = 0;
  for (let o = 0; o < octaves; o++) {
    const v = noise.sample(x, y);
    dx += noise.dx;
    dy += noise.dy;
    sum += (amp * v) / (1 + erosion * (dx * dx + dy * dy));
    norm += amp;
    amp *= gain;
    const nx = ROT_A * x - ROT_B * y + SHIFT_X;
    y = ROT_B * x + ROT_A * y + SHIFT_Y;
    x = nx;
  }
  return sum / norm;
}

export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = x <= e0 ? 0 : x >= e1 ? 1 : (x - e0) / (e1 - e0);
  return t * t * (3 - 2 * t);
};
