/**
 * Heightmap assembly and sampling: the base terrain plus every committed brush stroke.
 */
import { HEIGHTMAP_SIZE } from '../scene/constants';
import type { TerrainPresetId, TerrainShapeState, TerrainState } from '../scene/types';
import { applyStroke } from './brush';
import { finishBase, generateUnshaped, type UnshapedBase } from './generate';
import { shapeKey, shapesEqual } from './shape';

/**
 * Two memos (terrain-shaping spec): the last unshaped base, by seed and preset, and the last
 * finished base, by seed, preset and shape. Undo, redo and link loads with the same terrain cost
 * a copy plus stroke replay; a Shape drag reuses the unshaped base and costs only the shape pass.
 * Generation is pure, so caching it cannot change any result.
 */
let lastUnshaped: { seed: number; preset: TerrainPresetId; base: UnshapedBase } | null = null;
let lastShaped: { seed: number; preset: TerrainPresetId; shape: TerrainShapeState; h: Float32Array } | null = null;

/** A fresh copy of the finished base; `remember` lets it replace the memos (it reads them either way). */
function baseFor(t: TerrainState, remember: boolean): Float32Array {
  const { seed, preset, shape } = t;
  if (lastShaped && lastShaped.seed === seed && lastShaped.preset === preset && shapesEqual(lastShaped.shape, shape)) {
    return lastShaped.h.slice();
  }
  const unshaped =
    lastUnshaped && lastUnshaped.seed === seed && lastUnshaped.preset === preset ? lastUnshaped.base : generateUnshaped(seed, preset);
  const h = finishBase(unshaped, shape);
  if (!remember) return h;
  lastUnshaped = { seed, preset, base: unshaped };
  lastShaped = { seed, preset, shape, h };
  return h.slice();
}

export interface BuildOptions {
  /**
   * false: use the remembered bases when they match this terrain, but never replace them (the
   * sample gallery's stills, so building a sample's heightmap never evicts the open scene's
   * base). Default true.
   */
  remember?: boolean;
}

/** The full sculpted heightmap: the shaped base (generateBase), then every stroke replayed in order. */
export function buildHeightmap(terrain: TerrainState, opts?: BuildOptions): Float32Array {
  const h = baseFor(terrain, opts?.remember !== false);
  for (const stroke of terrain.strokes) applyStroke(h, stroke);
  return h;
}

/** Test hook: "seed:preset" of the remembered unshaped base, or null. */
export function __rememberedBaseKey(): string | null {
  return lastUnshaped ? `${lastUnshaped.seed}:${lastUnshaped.preset}` : null;
}

/** Test hook: "seed:preset:<shapeKey>" of the remembered finished base, or null. */
export function __rememberedShapedKey(): string | null {
  return lastShaped ? `${lastShaped.seed}:${lastShaped.preset}:${shapeKey(lastShaped.shape)}` : null;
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
