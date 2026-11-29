/**
 * The six object kinds: labels, whether turning one shows, and the bounding sphere the renderer
 * culls rays against. Every shape is written in object-local space (origin at the base point
 * plus lift, y up, turned by yaw) with its lowest point at local y = 0, in units of the
 * object's size; sdf.ts and objects.glsl hold the distance functions (the shape table in
 * .kiro/specs/objects/design.md gives every dimension).
 */
import type { ObjectKind } from '../scene/types';

export interface ObjectShapeDef {
  kind: ObjectKind;
  label: string;
  /** Turning it changes how it looks (the Turn slider is shown). */
  turns: boolean;
  /** Bounding sphere in units of size: centre height above the local origin, and radius. */
  bound: { y: number; r: number };
}

export const OBJECT_SHAPES: Record<ObjectKind, ObjectShapeDef> = {
  sphere: { kind: 'sphere', label: 'Sphere', turns: false, bound: { y: 1, r: 1 } },
  // Box of half-width 1 centred at y = 1; its corners are sqrt(3) out (1.74 keeps a margin).
  cube: { kind: 'cube', label: 'Cube', turns: true, bound: { y: 1, r: 1.74 } },
  // Radius 1, height 2: the rim of a cap is sqrt(2) from the centre.
  cylinder: { kind: 'cylinder', label: 'Cylinder', turns: false, bound: { y: 1, r: 1.42 } },
  // Base radius 1 at y = 0, apex at y = 2: rim and apex are both 1.25 from (0, 0.75, 0).
  cone: { kind: 'cone', label: 'Cone', turns: false, bound: { y: 0.75, r: 1.25 } },
  // Upright ring (axis along local x), ring radius 1, tube 0.25, centred at y = 1.25.
  torus: { kind: 'torus', label: 'Ring', turns: true, bound: { y: 1.25, r: 1.25 } },
  // Three stacked, slightly offset stones, 1.78 tall.
  cairn: { kind: 'cairn', label: 'Cairn', turns: true, bound: { y: 0.9, r: 1 } },
};
