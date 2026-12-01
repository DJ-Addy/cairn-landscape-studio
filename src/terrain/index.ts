export { TERRAIN_PRESETS, terraceValue, type TerrainPresetDef } from './presets';
export { finishBase, generateBase, generateUnshaped, type UnshapedBase } from './generate';
export {
  applyShape,
  boxBlur,
  erodeField,
  isNeutralShape,
  ROUGHNESS_BLUR_PASSES,
  ROUGHNESS_BLUR_RADIUS,
  shapeKey,
  shapesEqual,
  TERRACE_RISER,
} from './shape';
export { applyDab, applyStroke, dabSpacing, dabWork, strokeWork, unionRect } from './brush';
export { buildHeightmap, sampleHeight, randomSeed, type BuildOptions } from './heightfield';
export { pickTerrain, type TerrainHit } from './pick';
export { reliefThumbnail } from './thumbnail';
