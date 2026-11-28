/**
 * Seeded pseudo-random numbers for terrain generation.
 *
 * Everything here uses only integer ops and exactly-rounded float ops (+, -, *, /, sqrt),
 * so a seed produces bit-identical results in every JavaScript engine. That matters because
 * a shared link carries only the seed: the phone that opens it must rebuild the same terrain.
 */

export type Rng = () => number;

/** Coerces any number to an unsigned 32-bit seed (NaN and Infinity become 0). */
export function toSeed(seed: number): number {
  return Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0;
}

/** mulberry32: small, fast, good-quality 32-bit generator. Returns floats in [0, 1). */
export function mulberry32(seed: number): Rng {
  let a = toSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Derives an independent sub-seed from a seed and a stream number (murmur3 finalizer). */
export function deriveSeed(seed: number, stream: number): number {
  let h = (toSeed(seed) ^ Math.imul(toSeed(stream) + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** A uniformly distributed unit vector, by rejection sampling (no trigonometry, see above). */
export function randomUnit2(rng: Rng): [number, number] {
  for (;;) {
    const x = rng() * 2 - 1;
    const y = rng() * 2 - 1;
    const r2 = x * x + y * y;
    if (r2 > 0.01 && r2 <= 1) {
      const r = Math.sqrt(r2);
      return [x / r, y / r];
    }
  }
}
