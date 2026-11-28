/**
 * Heightmap assembly and sampling: the base terrain plus every committed brush stroke.
 */
import { HEIGHTMAP_SIZE } from '../scene/constants';
import type { TerrainPresetId, TerrainState } from '../scene/types';
import { applyStroke } from './brush';
import { generateBase } from './generate';

/**
 * Memo of the last generated base. Undo, redo and link loads rebuild with the same seed and
 * preset; this turns those rebuilds from a full generation into a copy plus stroke replay.
 * generateBase is pure, so caching it cannot change any result.
 */
let lastBase: { seed: number; preset: TerrainPresetId; h: Float32Array } | null = null;

function baseFor(seed: number, preset: TerrainPresetId): Float32Array {
  if (!lastBase || lastBase.seed !== seed || lastBase.preset !== preset) {
    lastBase = { seed, preset, h: generateBase(seed, preset) };
  }
  return lastBase.h.slice();
}

/** The full sculpted heightmap: generateBase, then every stroke replayed in order. */
export function buildHeightmap(terrain: TerrainState): Float32Array {
  const h = baseFor(terrain.seed, terrain.preset);
  for (const stroke of terrain.strokes) applyStroke(h, stroke);
  return h;
}

/**
 * Bilinear height at map coordinates (u, v), texel centres at (i + 0.5) / N, uv clamped to the
 * map (clamp-to-edge, like the GPU sampler). Non-finite input is treated as the map corner.
 */
export function sampleHeight(h: Float32Array, u: number, v: number): number {
  const n = HEIGHTMAP_SIZE;
  const max = n - 1;
  let tx = u * n - 0.5;
  let ty = v * n - 0.5;
  tx = tx > 0 ? (tx < max ? tx : max) : 0; // also maps NaN to 0
  ty = ty > 0 ? (ty < max ? ty : max) : 0;
  const x0 = Math.floor(tx);
  const y0 = Math.floor(ty);
  const x1 = x0 < max ? x0 + 1 : max;
  const y1 = y0 < max ? y0 + 1 : max;
  const fx = tx - x0;
  const fy = ty - y0;
  const r0 = y0 * n;
  const r1 = y1 * n;
  const a = h[r0 + x0] + (h[r0 + x1] - h[r0 + x0]) * fx;
  const b = h[r1 + x0] + (h[r1 + x1] - h[r1 + x0]) * fx;
  return a + (b - a) * fy;
}

/** A fresh uint32 seed. UI only: generation itself never touches Math.random. */
export function randomSeed(): number {
  return Math.floor(Math.random() * 4294967296) >>> 0;
}
