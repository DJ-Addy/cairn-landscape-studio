/**
 * Base terrain generation: preset recipe -> normalize -> soft border -> normalize again.
 * Pure and deterministic: same (seed, preset) gives a bit-identical heightmap in any browser.
 */
import { HEIGHTMAP_SIZE } from '../scene/constants';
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
  for (let i = 0; i < n * n; i++) {
    const h = raw[i] / peak;
    out[i] = h > 1 ? 1 : h < 0 ? 0 : h;
  }
  return out;
}

const distanceToEdge = (t: number): number => (t < 0.5 ? t : 1 - t);
