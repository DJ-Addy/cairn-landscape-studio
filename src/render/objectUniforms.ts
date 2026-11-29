/**
 * Objects -> shader uniforms (objects spec). Pure, like buildSceneUniforms: packObjects packs
 * only the scene's own fields. The base height of each object (the terrain under it) depends on
 * the live heightmap, so the renderer fills it in with seatObjects whenever the scene or the
 * heights change (every sculpt frame, rebuild and terrain change), into a new array: a final
 * render keeps the uniforms it started with, so its objects stay frozen with its copy of the
 * heights. (The shader used to read the terrain under every object per pixel; holding those in
 * per-pixel arrays cost about 2.3 ms a frame on the integrated GPU.)
 *
 * uObj, per object i (OBJECT_COUNT_MAX of them, unused slots 0):
 *   [3i]     x = 2u - 1, z = 2v - 1, lift, size
 *   [3i + 1] kind index, material index, cos yaw, sin yaw
 *   [3i + 2] bound centre height above the local origin, bound radius (world units),
 *            base height (world y of the terrain under the object; 0 until seatObjects), 0
 * uObjMat, per material m (OBJECT_MATERIAL_IDS order):
 *   [4m]     albedo, spec
 *   [4m + 1] albedo2, gloss
 *   [4m + 2] tint, mirror
 *   [4m + 3] glass (0 or 1), ior, checker (0 or 1), 0
 */
import { OBJECT_COUNT_MAX, WORLD_HALF } from '../scene/constants';
import { OBJECT_KINDS, OBJECT_MATERIAL_IDS, type SceneObject } from '../scene/types';
import { OBJECT_MATERIALS } from '../objects/materials';
import { OBJECT_SHAPES } from '../objects/shapes';
import { objectTurn, terrainHeightAt } from '../objects/sdf';

/** Floats per object in uObj (three vec4). */
export const OBJ_FLOATS = 12;
/** Floats per material in uObjMat (four vec4). */
export const OBJ_MAT_FLOATS = 16;

export function packObjects(objects: readonly SceneObject[]): Float32Array {
  const out = new Float32Array(OBJECT_COUNT_MAX * OBJ_FLOATS);
  const n = Math.min(objects.length, OBJECT_COUNT_MAX);
  for (let i = 0; i < n; i++) {
    const o = objects[i];
    const kind = Math.max(0, OBJECT_KINDS.indexOf(o.kind));
    const material = Math.max(0, OBJECT_MATERIAL_IDS.indexOf(o.material));
    const [c, s] = objectTurn(o);
    const b = OBJECT_SHAPES[OBJECT_KINDS[kind]].bound;
    out.set(
      [(2 * o.u - 1) * WORLD_HALF, (2 * o.v - 1) * WORLD_HALF, o.lift, o.size, kind, material, c, s, b.y * o.size, b.r * o.size, 0, 0],
      i * OBJ_FLOATS,
    );
  }
  return out;
}

/** The object material table as uObjMat: constant, built once. */
export const OBJECT_MATERIAL_DATA: Float32Array = (() => {
  const out = new Float32Array(OBJECT_MATERIAL_IDS.length * OBJ_MAT_FLOATS);
  OBJECT_MATERIAL_IDS.forEach((id, m) => {
    const d = OBJECT_MATERIALS[id];
    out.set(
      [...d.albedo, d.spec, ...d.albedo2, d.gloss, ...d.tint, d.mirror, d.glass ? 1 : 0, d.ior, d.checker ? 1 : 0, 0],
      m * OBJ_MAT_FLOATS,
    );
  });
  return out;
})();

/**
 * A copy of packed objects with each base height (uObj[3i + 2].z) read from the heightmap at the
 * object's (x, z), exactly as the shader's terrainH and src/objects' objectOrigin read it.
 */
export function seatObjects(packed: Float32Array, count: number, heights: Float32Array): Float32Array {
  const out = new Float32Array(packed);
  for (let i = 0; i < Math.min(count, OBJECT_COUNT_MAX); i++) {
    const o = i * OBJ_FLOATS;
    out[o + 10] = terrainHeightAt(heights, out[o], out[o + 1]);
  }
  return out;
}
