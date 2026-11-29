/** Primitive objects (objects spec): shapes, their CPU distance functions, picking, materials and placement. */
export { OBJECT_SHAPES, type ObjectShapeDef } from './shapes';
export {
  OBJ_HIT,
  objectBound,
  objectOrigin,
  objectTurn,
  pickObject,
  sdfCairn,
  sdfCone,
  sdfCube,
  sdfCylinder,
  sdfObject,
  sdfShape,
  sdfSphere,
  sdfTorus,
  smin,
  terrainHeightAt,
  type ObjectHit,
} from './sdf';
export { OBJECT_MATERIALS, objectSwatch, type ObjectMaterialDef } from './materials';
export { DROP_CLEARANCE, DROP_STEP, DROP_STEPS_MAX, DUPLICATE_OFFSET, dropSpot, duplicateSpot, liftToWater } from './place';
