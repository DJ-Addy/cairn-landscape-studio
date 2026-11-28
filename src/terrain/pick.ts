/**
 * CPU ray vs heightfield, for placing the brush under the cursor. Samples the surface the same
 * way the GPU does (bilinear, texel centres), so the brush lands where the preview shows ground.
 */
import { HEIGHT_SCALE, HEIGHTMAP_SIZE, WORLD_HALF } from '../scene/constants';
import type { Vec3 } from '../scene/math';
import { sampleHeight } from './heightfield';

export interface TerrainHit {
  u: number;
  v: number;
  texelX: number;
  texelY: number;
  position: Vec3;
}

/** March step in world units: a quarter of a texel, fine enough not to skip a one-texel spike. */
const STEP = (2 * WORLD_HALF) / HEIGHTMAP_SIZE / 4;
/** Bisection rounds after the march brackets the surface (step / 2^20, far below a texel). */
const REFINE_STEPS = 20;

/** First intersection of the ray with the terrain tile, or null if it misses the tile. */
export function pickTerrain(h: Float32Array, origin: Vec3, dir: Vec3): TerrainHit | null {
  const len = Math.hypot(dir[0], dir[1], dir[2]);
  if (!(len > 0) || !Number.isFinite(len)) return null;
  if (!origin.every(Number.isFinite)) return null;
  const d: Vec3 = [dir[0] / len, dir[1] / len, dir[2] / len];

  // Clip the ray to the terrain's bounding box (slab test).
  let tEnter = 0;
  let tExit = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    const lo = axis === 1 ? 0 : -WORLD_HALF;
    const hi = axis === 1 ? HEIGHT_SCALE : WORLD_HALF;
    const o = origin[axis];
    if (Math.abs(d[axis]) < 1e-12) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let ta = (lo - o) / d[axis];
    let tb = (hi - o) / d[axis];
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > tEnter) tEnter = ta;
    if (tb < tExit) tExit = tb;
    if (tEnter > tExit) return null;
  }

  // Height of the ray above the surface at distance t (negative once below ground).
  const gap = (t: number): number => {
    const x = origin[0] + d[0] * t;
    const z = origin[2] + d[2] * t;
    const ground = HEIGHT_SCALE * sampleHeight(h, (x / WORLD_HALF + 1) / 2, (z / WORLD_HALF + 1) / 2);
    return origin[1] + d[1] * t - ground;
  };

  let ta = tEnter;
  if (gap(ta) <= 0) return hitAt(origin, d, ta); // starts on or under the surface
  // The box diagonal bounds the march; the count also guards against a step lost to rounding
  // when the origin is very far away.
  const maxSteps = Math.ceil(Math.min(tExit - tEnter, 4 * WORLD_HALF) / STEP) + 1;
  for (let step = 1; step <= maxSteps; step++) {
    const tb = step === maxSteps ? tExit : Math.min(tEnter + step * STEP, tExit);
    if (gap(tb) <= 0) {
      let lo = ta;
      let hi = tb;
      for (let i = 0; i < REFINE_STEPS; i++) {
        const mid = 0.5 * (lo + hi);
        if (gap(mid) > 0) lo = mid;
        else hi = mid;
      }
      return hitAt(origin, d, hi);
    }
    if (tb >= tExit) return null;
    ta = tb;
  }
  return null;
}

function hitAt(origin: Vec3, d: Vec3, t: number): TerrainHit {
  const position: Vec3 = [origin[0] + d[0] * t, origin[1] + d[1] * t, origin[2] + d[2] * t];
  const u = clamp01((position[0] / WORLD_HALF + 1) / 2);
  const v = clamp01((position[2] / WORLD_HALF + 1) / 2);
  const last = HEIGHTMAP_SIZE - 1;
  return {
    u,
    v,
    texelX: Math.min(last, Math.floor(u * HEIGHTMAP_SIZE)),
    texelY: Math.min(last, Math.floor(v * HEIGHTMAP_SIZE)),
    position,
  };
}

const clamp01 = (x: number): number => (x > 0 ? (x < 1 ? x : 1) : 0);
