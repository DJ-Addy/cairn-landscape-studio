/**
 * Where Add and Duplicate put an object (objects spec R7.1-R7.4): pure rules on (u, v), so the
 * app's recipes and the tests share them. Every result is on the link's 0.001 grid.
 */
import { OBJECT_LIFT_MAX } from '../scene/constants';
import type { SceneObject } from '../scene/types';

/** Two objects closer than this in (u, v) would stack unseen. */
export const DROP_CLEARANCE = 0.02;
/** Spiral step when Add steps clear of placed objects. */
export const DROP_STEP = 0.04;
/** Most spiral steps Add takes. */
export const DROP_STEPS_MAX = 12;
/** How far Duplicate moves the copy in u and in v. */
export const DUPLICATE_OFFSET = 0.03;

const grid = (x: number): number => {
  const r = Math.round(x * 1000) / 1000;
  return r === 0 ? 0 : r; // never -0
};
const clamp01 = (x: number): number => (x > 0 ? (x < 1 ? x : 1) : 0);
const GOLDEN_ANGLE = 2.399963229728653;

function clear(objects: readonly SceneObject[], u: number, v: number): boolean {
  for (const o of objects) if (Math.hypot(o.u - u, o.v - v) < DROP_CLEARANCE) return false;
  return true;
}

/**
 * Where Add puts an object: `at` (the frame-centre hit, or (0.5, 0.5)) when nothing placed is
 * within DROP_CLEARANCE of it; otherwise the first clear point of a spiral stepping out by
 * DROP_STEP (at most DROP_STEPS_MAX steps, then the last one), clamped to [0, 1].
 */
export function dropSpot(objects: readonly SceneObject[], at: { u: number; v: number }): { u: number; v: number } {
  const u0 = clamp01(Number.isFinite(at.u) ? at.u : 0.5);
  const v0 = clamp01(Number.isFinite(at.v) ? at.v : 0.5);
  let spot = { u: grid(u0), v: grid(v0) };
  if (clear(objects, spot.u, spot.v)) return spot;
  for (let k = 1; k <= DROP_STEPS_MAX; k++) {
    const r = DROP_STEP * k;
    const a = k * GOLDEN_ANGLE;
    spot = { u: grid(clamp01(u0 + r * Math.cos(a))), v: grid(clamp01(v0 + r * Math.sin(a))) };
    if (clear(objects, spot.u, spot.v)) return spot;
  }
  return spot;
}

/** Where Duplicate puts the copy: +0.03 in u and v, -0.03 on an axis where +0.03 would leave [0, 1]. */
export function duplicateSpot(obj: SceneObject): { u: number; v: number } {
  const step = (x: number) => grid(x + DUPLICATE_OFFSET <= 1 ? x + DUPLICATE_OFFSET : x - DUPLICATE_OFFSET);
  return { u: step(obj.u), v: step(obj.v) };
}

/**
 * The lift that puts a base at world height baseY on the water surface at waterY: 0 when the
 * base is already at or above it, at most OBJECT_LIFT_MAX, on the 0.001 grid.
 */
export function liftToWater(baseY: number, waterY: number): number {
  if (!Number.isFinite(baseY) || !Number.isFinite(waterY)) return 0;
  return grid(Math.min(Math.max(waterY - baseY, 0), OBJECT_LIFT_MAX));
}
