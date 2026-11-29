/**
 * The CPU mirror of src/render/shaders/objects.glsl: the signed distance functions of the six
 * object kinds, where an object sits on the live heightmap, and picking an object along a ray.
 *
 * Same inputs, same constants, same formulas and the same order of operations as the GLSL;
 * change both in the same change (shaders.md, "The TypeScript mirror rule for object SDFs").
 * The click that selects an object in the viewport and the drag that moves it go through
 * here, so where the CPU thinks an object is must be where the shader draws it.
 *
 * Distances are in world units. q is a point in object-local space (origin at the base point
 * plus lift, y up, already turned by yaw) and s the object's size.
 */
import { HEIGHT_SCALE, TERRAIN_EDGE_FADE, WORLD_HALF } from '../scene/constants';
import { DEG, type Vec3 } from '../scene/math';
import type { ObjectKind, SceneObject } from '../scene/types';
import { sampleHeight } from '../terrain/heightfield';
import { OBJECT_SHAPES } from './shapes';

const len2 = (x: number, y: number): number => Math.sqrt(x * x + y * y);
const len3 = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);
const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);

/** Polynomial smooth minimum (k > 0): min(a, b) with a rounded fillet of width k. */
export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Ellipsoid of radii r centred at the origin (a bound, exact on the surface). */
function ellipsoid(x: number, y: number, z: number, rx: number, ry: number, rz: number): number {
  const k0 = len3(x / rx, y / ry, z / rz);
  const k1 = len3(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return (k0 * (k0 - 1)) / Math.max(k1, 1e-12);
}

/** Sphere of radius s resting on the origin. */
export function sdfSphere(q: Vec3, s: number): number {
  return len3(q[0], q[1] - s, q[2]) - s;
}

/** Box of half-width s centred at (0, s, 0), edges rounded by 0.06 s. */
export function sdfCube(q: Vec3, s: number): number {
  const r = 0.06 * s;
  const bx = Math.abs(q[0]) - (s - r);
  const by = Math.abs(q[1] - s) - (s - r);
  const bz = Math.abs(q[2]) - (s - r);
  return len3(Math.max(bx, 0), Math.max(by, 0), Math.max(bz, 0)) + Math.min(Math.max(bx, Math.max(by, bz)), 0) - r;
}

/** Upright cylinder of radius s from y = 0 to 2 s, cap edges rounded by 0.1 s. */
export function sdfCylinder(q: Vec3, s: number): number {
  const r = 0.1 * s;
  const dx = len2(q[0], q[2]) - (s - r);
  const dy = Math.abs(q[1] - s) - (s - r);
  return Math.min(Math.max(dx, dy), 0) + len2(Math.max(dx, 0), Math.max(dy, 0)) - r;
}

/** Cone with base radius s at y = 0 and its apex at y = 2 s (exact capped cone, top radius 0). */
export function sdfCone(q: Vec3, s: number): number {
  // In the (radius, height) plane, about the centre (0, s): bottom radius s at -s, apex at +s.
  const qx = len2(q[0], q[2]);
  const qy = q[1] - s;
  const k2x = -s;
  const k2y = 2 * s;
  const cax = qx - Math.min(qx, qy < 0 ? s : 0);
  const cay = Math.abs(qy) - s;
  const t = clamp(((0 - qx) * k2x + (s - qy) * k2y) / (k2x * k2x + k2y * k2y), 0, 1);
  const cbx = qx - 0 + k2x * t;
  const cby = qy - s + k2y * t;
  const sign = cbx < 0 && cay < 0 ? -1 : 1;
  return sign * Math.sqrt(Math.min(cax * cax + cay * cay, cbx * cbx + cby * cby));
}

/** Upright ring: axis along local x, ring radius s, tube radius 0.25 s, centred at (0, 1.25 s, 0). */
export function sdfTorus(q: Vec3, s: number): number {
  const ring = len2(q[1] - 1.25 * s, q[2]) - s;
  return len2(ring, q[0]) - 0.25 * s;
}

/**
 * Three flattened stones joined by a smooth minimum, each a little off the vertical axis so a
 * turn shows. The ellipsoid distance overestimates away from the surface, so the result is
 * scaled by 0.9 and sphere tracing never steps through a stone.
 */
export function sdfCairn(q: Vec3, s: number): number {
  const x = q[0];
  const y = q[1];
  const z = q[2];
  const b = ellipsoid(x - 0.04 * s, y - 0.41 * s, z, 0.55 * s, 0.41 * s, 0.55 * s);
  const m = ellipsoid(x + 0.05 * s, y - 1.05 * s, z - 0.02 * s, 0.42 * s, 0.32 * s, 0.42 * s);
  const t = ellipsoid(x - 0.03 * s, y - 1.55 * s, z + 0.02 * s, 0.3 * s, 0.23 * s, 0.3 * s);
  const k = 0.08 * s;
  return 0.9 * smin(smin(b, m, k), t, k);
}

export function sdfShape(kind: ObjectKind, q: Vec3, s: number): number {
  switch (kind) {
    case 'sphere':
      return sdfSphere(q, s);
    case 'cube':
      return sdfCube(q, s);
    case 'cylinder':
      return sdfCylinder(q, s);
    case 'cone':
      return sdfCone(q, s);
    case 'torus':
      return sdfTorus(q, s);
    case 'cairn':
      return sdfCairn(q, s);
  }
}

/**
 * World terrain height at world x, z exactly as terrainH in terrain.glsl: the bilinear height
 * times HEIGHT_SCALE, eased down to 0 over the last TERRAIN_EDGE_FADE at the tile's edge.
 */
export function terrainHeightAt(h: Float32Array, x: number, z: number): number {
  const ex = clamp((1 - Math.abs(x)) * (1 / TERRAIN_EDGE_FADE), 0, 1);
  const ez = clamp((1 - Math.abs(z)) * (1 / TERRAIN_EDGE_FADE), 0, 1);
  let fade = ex * ez;
  fade = fade * fade * (3 - 2 * fade);
  return sampleHeight(h, x * 0.5 + 0.5, z * 0.5 + 0.5) * HEIGHT_SCALE * fade;
}

/** World position of the object's local origin: (2u - 1, terrain height there + lift, 2v - 1). */
export function objectOrigin(h: Float32Array, obj: SceneObject): Vec3 {
  const x = (2 * obj.u - 1) * WORLD_HALF;
  const z = (2 * obj.v - 1) * WORLD_HALF;
  return [x, terrainHeightAt(h, x, z) + obj.lift, z];
}

/** cos and sin of the object's turn: computed once per object (the shader gets them as uniforms). */
export function objectTurn(obj: SceneObject): [number, number] {
  const a = obj.yaw * DEG;
  return [Math.cos(a), Math.sin(a)];
}

/** The world offset d turned into object-local space: (c dx - s dz, dy, s dx + c dz). */
function toLocal(d: Vec3, c: number, s: number): Vec3 {
  return [c * d[0] - s * d[2], d[1], s * d[0] + c * d[2]];
}

/** World-space signed distance from p to the object whose local origin is `origin`. */
export function sdfObject(obj: SceneObject, origin: Vec3, p: Vec3): number {
  const [c, s] = objectTurn(obj);
  return sdfShape(obj.kind, toLocal([p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]], c, s), obj.size);
}

/** The object's bounding sphere in world space. */
export function objectBound(obj: SceneObject, origin: Vec3): { centre: Vec3; radius: number } {
  const b = OBJECT_SHAPES[obj.kind].bound;
  return { centre: [origin[0], origin[1] + b.y * obj.size, origin[2]], radius: b.r * obj.size };
}

export interface ObjectHit {
  index: number;
  t: number;
  position: Vec3;
}

/** Hit threshold of the sphere trace, grown with distance as (1 + t) (OBJ_HIT in objects.glsl). */
export const OBJ_HIT = 0.0006;
/** Most sphere-tracing steps per candidate object. */
const PICK_STEPS = 128;
/** The culling bound is a hair over the shape's (objectBound in objects.glsl), so a hit just outside the surface is never culled. */
const BOUND_MARGIN = 0.002;

/**
 * Nearest object hit along the ray, or null. Per-ray culling against every bounding sphere,
 * then sphere tracing of each candidate inside its own span (at most 128 steps). Objects
 * whose surface contains the ray origin are skipped, like the shader's eye rays. Pure: the
 * caller compares t with pickTerrain's hit to decide what is in front.
 */
export function pickObject(objects: readonly SceneObject[], h: Float32Array, origin: Vec3, dir: Vec3): ObjectHit | null {
  if (objects.length === 0) return null;
  const l = len3(dir[0], dir[1], dir[2]);
  if (!(l > 0) || !Number.isFinite(l) || !origin.every(Number.isFinite)) return null;
  const rd: Vec3 = [dir[0] / l, dir[1] / l, dir[2] / l];
  let best: ObjectHit | null = null;
  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    const o = objectOrigin(h, obj);
    const { centre, radius: shapeRadius } = objectBound(obj, o);
    const radius = shapeRadius + BOUND_MARGIN;
    // Analytic ray-sphere test: the span of the ray inside the bound.
    const ox = origin[0] - centre[0];
    const oy = origin[1] - centre[1];
    const oz = origin[2] - centre[2];
    const b = ox * rd[0] + oy * rd[1] + oz * rd[2];
    const c = ox * ox + oy * oy + oz * oz - radius * radius;
    const disc = b * b - c;
    if (disc < 0) continue;
    const root = Math.sqrt(disc);
    const tOut = -b + root;
    let t = Math.max(-b - root, 0);
    if (tOut <= 0 || (best && t >= best.t)) continue;
    if (c < 0 && sdfObject(obj, o, origin) < 0) continue; // the eye is inside this one
    const tEnd = best ? Math.min(tOut, best.t) : tOut;
    for (let step = 0; step < PICK_STEPS && t <= tEnd; step++) {
      const p: Vec3 = [origin[0] + rd[0] * t, origin[1] + rd[1] * t, origin[2] + rd[2] * t];
      const d = sdfObject(obj, o, p);
      if (d < OBJ_HIT * (1 + t)) {
        best = { index: i, t, position: p };
        break;
      }
      t += d;
    }
  }
  return best;
}
