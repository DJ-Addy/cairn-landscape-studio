/**
 * Base terrain generation: preset recipe -> normalize -> soft border -> normalize again to the
 * preset's relief -> (for sand) slopes limited to the angle of repose.
 * Pure and deterministic: same (seed, preset) gives a bit-identical heightmap in any browser.
 */
import { HEIGHT_SCALE, HEIGHTMAP_SIZE, WORLD_HALF } from '../scene/constants';
import type { TerrainPresetId } from '../scene/types';
import { createNoiseKit } from './kit';
import { fbm, smoothstep } from './noise';
import { toSeed } from './prng';
import { TERRAIN_PRESETS, type TerrainPresetDef } from './presets';

/** Noise channel for the coastline wobble of the soft border (unused by the recipes). */
const BORDER_CHANNEL = 0xb0de;
/** How far (in map fractions) the border wobbles in and out. */
const BORDER_WOBBLE = 0.015;
/**
 * The border is exactly 0 inside this distance from the edge. Larger than the wobble plus
 * half a texel, so the outermost texels always meet the renderer's ground plane at 0.
 */
const BORDER_FLAT = 0.024;

export function generateBase(seed: number, preset: TerrainPresetId): Float32Array {
  const def: TerrainPresetDef = TERRAIN_PRESETS[preset] ?? TERRAIN_PRESETS.peaks;
  const kit = createNoiseKit(toSeed(seed));
  const field = def.recipe(kit);
  const n = HEIGHTMAP_SIZE;
  const raw = new Float64Array(n * n);
  let lo = Infinity;
  let hi = -Infinity;
  for (let y = 0; y < n; y++) {
    const v = (y + 0.5) / n;
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const h = field((x + 0.5) / n, v, i);
      raw[i] = h;
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
  }

  const out = new Float32Array(n * n);
  if (!(hi > lo)) return out; // degenerate recipe output: flat ground rather than NaN

  const noise = kit.noise(BORDER_CHANNEL);
  const wobble = kit.coarse((u, v) => fbm(noise, u * 5, v * 5, 2), 33);
  const span = hi - lo;
  let peak = 0;
  for (let y = 0; y < n; y++) {
    const dv = distanceToEdge((y + 0.5) / n);
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      // The product of two per-axis ramps rounds the corners; the wobble keeps the shoreline
      // from being a straight line.
      const w = BORDER_WOBBLE * wobble[i];
      const mask = smoothstep(BORDER_FLAT, def.edge, distanceToEdge((x + 0.5) / n) + w) * smoothstep(BORDER_FLAT, def.edge, dv + w);
      const h = ((raw[i] - lo) / span) * mask;
      raw[i] = h;
      if (h > peak) peak = h;
    }
  }
  if (!(peak > 0)) return out;
  // The highest point lands on the preset's relief (1 for most presets).
  const relief = def.relief > 0 && def.relief < 1 ? def.relief : 1;
  for (let i = 0; i < n * n; i++) raw[i] = (raw[i] / peak) * relief;
  if (def.talus !== undefined && def.talus > 0) {
    // World rise over run -> heightmap units per texel.
    limitSlope(raw, n, (def.talus * 2 * WORLD_HALF) / n / HEIGHT_SCALE);
  }
  for (let i = 0; i < n * n; i++) {
    const h = raw[i];
    out[i] = h > 1 ? 1 : h < 0 ? 0 : h;
  }
  return out;
}

const distanceToEdge = (t: number): number => (t < 0.5 ? t : 1 - t);

/**
 * Lowers heights until no texel stands more than `step` above any of its 8 neighbours (step
 * times sqrt 2 for a diagonal one): h(p) becomes the minimum over all q of h(q) plus step
 * times the chamfer distance from q to p. Like sand at its angle of repose, a crest whose lee
 * is too steep slumps into a straight slip face, while gentler ground keeps its exact height.
 * Two raster passes compute this exactly for the 3 x 3 chamfer metric. Heights only go down,
 * so a border at 0 stays at 0.
 */
function limitSlope(h: Float64Array, n: number, step: number): void {
  const diag = step * Math.SQRT2;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      let v = h[i];
      if (x > 0 && h[i - 1] + step < v) v = h[i - 1] + step;
      if (y > 0) {
        const up = i - n;
        if (h[up] + step < v) v = h[up] + step;
        if (x > 0 && h[up - 1] + diag < v) v = h[up - 1] + diag;
        if (x < n - 1 && h[up + 1] + diag < v) v = h[up + 1] + diag;
      }
      h[i] = v;
    }
  }
  for (let y = n - 1; y >= 0; y--) {
    for (let x = n - 1; x >= 0; x--) {
      const i = y * n + x;
      let v = h[i];
      if (x < n - 1 && h[i + 1] + step < v) v = h[i + 1] + step;
      if (y < n - 1) {
        const down = i + n;
        if (h[down] + step < v) v = h[down] + step;
        if (x < n - 1 && h[down + 1] + diag < v) v = h[down + 1] + diag;
        if (x > 0 && h[down - 1] + diag < v) v = h[down - 1] + diag;
      }
      h[i] = v;
    }
  }
}
