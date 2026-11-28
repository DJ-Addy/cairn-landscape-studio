/**
 * Small vector maths shared by the CPU side (brush picking, UI) and mirrored in GLSL.
 * Keep these formulas in sync with src/render/shaders: the shader builds camera rays
 * and the sun direction with exactly the same conventions.
 */
import { CAMERA_TARGET_Y, HEIGHTMAP_SIZE, WORLD_HALF } from './constants';
import type { CameraState, SunState } from './types';

export type Vec3 = [number, number, number];

export const DEG = Math.PI / 180;

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);

/** Unit vector pointing from the scene towards the sun. */
export function sunDirection(sun: SunState): Vec3 {
  const az = sun.azimuth * DEG;
  const el = sun.elevation * DEG;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
}

export interface CameraBasis {
  position: Vec3;
  target: Vec3;
  /** Unit vector the camera looks along. */
  forward: Vec3;
  /** Unit vector to the right of the image. */
  right: Vec3;
  /** Unit vector to the top of the image. */
  up: Vec3;
  /** tan(fov / 2), fov being the vertical field of view. */
  tanHalfFov: number;
}

export function cameraBasis(cam: CameraState): CameraBasis {
  const yaw = cam.yaw * DEG;
  const pitch = cam.pitch * DEG;
  const target: Vec3 = [0, CAMERA_TARGET_Y, 0];
  const offset: Vec3 = [
    Math.sin(yaw) * Math.cos(pitch) * cam.distance,
    Math.sin(pitch) * cam.distance,
    Math.cos(yaw) * Math.cos(pitch) * cam.distance,
  ];
  const position = add(target, offset);
  const forward = normalize(sub(target, position));
  const right = normalize(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  return { position, target, forward, right, up, tanHalfFov: Math.tan((cam.fov * DEG) / 2) };
}

/**
 * Primary ray through a point on the image plane.
 * ndcX, ndcY in [-1, 1] (x right, y up); aspect = width / height.
 * The fov is the vertical one for landscape frames (aspect >= 1) and the horizontal one for
 * portrait frames, so a tall phone viewport still shows the whole terrain.
 * GLSL mirror: t = aspect < 1 ? tanHalfFov / aspect : tanHalfFov;
 *              dir = normalize(forward + right * ndc.x * t * aspect + up * ndc.y * t)
 */
export function screenRay(
  basis: CameraBasis,
  ndcX: number,
  ndcY: number,
  aspect: number,
): { origin: Vec3; dir: Vec3 } {
  const t = aspect < 1 ? basis.tanHalfFov / aspect : basis.tanHalfFov;
  const sx = ndcX * t * aspect;
  const sy = ndcY * t;
  const dir = normalize([
    basis.forward[0] + basis.right[0] * sx + basis.up[0] * sy,
    basis.forward[1] + basis.right[1] * sx + basis.up[1] * sy,
    basis.forward[2] + basis.right[2] * sx + basis.up[2] * sy,
  ]);
  return { origin: basis.position, dir };
}

/**
 * Texel <-> world mapping. Texel (x, y) has its centre at
 * u = (x + 0.5) / N, v = (y + 0.5) / N, world x = (2u - 1) · WORLD_HALF, world z = (2v - 1) · WORLD_HALF.
 * In GLSL the heightmap texture is sampled at uv = (world.xz / WORLD_HALF + 1) / 2.
 */
export function worldToUv(x: number, z: number): [number, number] {
  return [(x / WORLD_HALF + 1) / 2, (z / WORLD_HALF + 1) / 2];
}

export function uvToWorld(u: number, v: number): [number, number] {
  return [(2 * u - 1) * WORLD_HALF, (2 * v - 1) * WORLD_HALF];
}

export function uvToTexel(u: number, v: number): [number, number] {
  return [u * HEIGHTMAP_SIZE - 0.5, v * HEIGHTMAP_SIZE - 0.5];
}
