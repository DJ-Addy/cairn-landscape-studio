/**
 * Material blend weights: the CPU mirror of `blendWeights` in
 * src/render/shaders/material.glsl. Keep the two line for line identical.
 *
 * Weights for the four layers (shore, mid, high, cliff):
 *   up   = band(shore, height)       shore -> mid
 *   top  = band(peak, height)        mid -> high
 *   c    = band(cliff, slope)        anything -> cliff
 *   w    = [(1-c)(1-up), (1-c)·up·(1-top), (1-c)·up·top, c] / sum
 * Each factor is in [0, 1], so every weight is >= 0 and the sum is 1 before normalizing;
 * the division only removes rounding error.
 */
import type { MaterialId } from '../scene/types';
import { MATERIALS, type MaterialBlend } from './materials';

export type BlendWeights = [number, number, number, number];

/** Same formula as GLSL smoothstep, but defined for e1 <= e0 too (the width is floored). */
export function band(e0: number, e1: number, x: number): number {
  const t = Math.min(Math.max((x - e0) / Math.max(e1 - e0, 1e-6), 0), 1);
  return t * t * (3 - 2 * t);
}

/** Clamp to [0, 1]; NaN becomes 0. */
function clean01(x: number): number {
  if (Number.isNaN(x)) return 0;
  return Math.min(Math.max(x, 0), 1);
}

export function blendWeightsFor(height: number, slope: number, b: MaterialBlend): BlendWeights {
  const h = clean01(height);
  const s = clean01(slope);
  const up = band(b.shore[0], b.shore[1], h);
  const top = band(b.peak[0], b.peak[1], h);
  const c = band(b.cliff[0], b.cliff[1], s);
  const flat = 1 - c;
  const w0 = flat * (1 - up);
  const w1 = flat * up * (1 - top);
  const w2 = flat * up * top;
  const w3 = c;
  const sum = Math.max(w0 + w1 + w2 + w3, 1e-6);
  return [w0 / sum, w1 / sum, w2 / sum, w3 / sum];
}

/**
 * Blend weights of material `id` at a height (heightmap units, 0..1) and a slope
 * (1 - normal.y, 0..1). Inputs are clamped, NaN counts as 0. Every weight is >= 0
 * and they sum to 1.
 */
export function blendWeights(height: number, slope: number, id: MaterialId): BlendWeights {
  const def = MATERIALS[id] ?? MATERIALS.alpine;
  return blendWeightsFor(height, slope, def.blend);
}
