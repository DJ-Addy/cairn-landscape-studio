/**
 * Shared world dimensions and value ranges. The renderer, the terrain module, the UI
 * and the scene validator all read from here, so the CPU and the GPU agree on space.
 */

/** Heightmap resolution (square). Index of texel (x, y) is y * HEIGHTMAP_SIZE + x. */
export const HEIGHTMAP_SIZE = 256;

/** The terrain covers world x and z in [-WORLD_HALF, WORLD_HALF]. */
export const WORLD_HALF = 1;

/** World-space y of a heightmap value of 1. Heights are in [0, 1], so world y is in [0, HEIGHT_SCALE]. */
export const HEIGHT_SCALE = 0.42;

/** The orbit camera looks at (0, CAMERA_TARGET_Y, 0). */
export const CAMERA_TARGET_Y = 0.12;

export const SUN_ELEVATION_MIN = -4;
export const SUN_ELEVATION_MAX = 89;

export const CAMERA_PITCH_MIN = 3;
export const CAMERA_PITCH_MAX = 85;
export const CAMERA_DISTANCE_MIN = 1.1;
export const CAMERA_DISTANCE_MAX = 6;
export const CAMERA_FOV_MIN = 25;
export const CAMERA_FOV_MAX = 75;

export const HAZE_MIN = 0;
export const HAZE_MAX = 1;

/**
 * Atmosphere slider ranges (sky.atmosphere, atmosphere spec R5.6). Cloud coverage is relative
 * to the sky preset's own deck: 0 clear, 0.5 the preset's deck unchanged, 1 overcast. Cloud
 * height is the deck's apparent height (0.5 unchanged). Fog density 0 means no ground fog;
 * fog height is the top of the fog layer in heightmap units (world y = height * HEIGHT_SCALE).
 */
export const CLOUD_COVERAGE_MIN = 0;
export const CLOUD_COVERAGE_MAX = 1;
export const CLOUD_ALTITUDE_MIN = 0;
export const CLOUD_ALTITUDE_MAX = 1;
export const FOG_DENSITY_MIN = 0;
export const FOG_DENSITY_MAX = 1;
export const FOG_HEIGHT_MIN = 0;
export const FOG_HEIGHT_MAX = 1;

/**
 * Water level range, in heightmap units. The tile's border eases down to the ground plane at
 * height 0, so water at 0 would sit exactly on that plane and outline the tile as a square
 * moat; a level just above it keeps a clean shoreline. Above 0.8 only a few summits of the
 * tallest preset stay dry and the default view would be under water, so the range stops there.
 */
export const WATER_LEVEL_MIN = 0.02;
export const WATER_LEVEL_MAX = 0.8;

/**
 * Terrain shape ranges (terrain.shape, terrain-shaping spec). Roughness 1, erosion 0 and
 * terraces 0 leave the preset as designed; terraces is an integer count of steps.
 */
export const SHAPE_ROUGHNESS_MIN = 0;
export const SHAPE_ROUGHNESS_MAX = 2;
export const SHAPE_EROSION_MIN = 0;
export const SHAPE_EROSION_MAX = 1;
export const SHAPE_TERRACES_MIN = 0;
export const SHAPE_TERRACES_MAX = 12;
export const SHAPE_TERRACE_STRENGTH_MIN = 0;
export const SHAPE_TERRACE_STRENGTH_MAX = 1;

export const BRUSH_RADIUS_MIN = 2;
export const BRUSH_RADIUS_MAX = 48;
export const BRUSH_STRENGTH_MIN = 0.01;
export const BRUSH_STRENGTH_MAX = 1;

/**
 * Primitive objects (objects spec): at most OBJECT_COUNT_MAX per scene; size is the object's
 * scale in world units (a sphere's radius), lift the world height added to the terrain under
 * it (a negative lift sinks it in).
 */
export const OBJECT_COUNT_MAX = 12;
export const OBJECT_SIZE_MIN = 0.02;
export const OBJECT_SIZE_MAX = 0.4;
export const OBJECT_LIFT_MIN = -0.1;
export const OBJECT_LIFT_MAX = 0.5;

/**
 * Width of the tile's edge fade in world units: the last few texels ease down to the ground
 * plane. Injected into the shader as EDGE_FADE (terrainH) and used by terrainHeightAt in
 * src/objects/sdf.ts, so objects seat on exactly the surface the shader draws.
 */
export const TERRAIN_EDGE_FADE = 0.035;

/** Final render defaults (PRD: 1280 x 720 in under 20 s). */
export const FINAL_RENDER_WIDTH = 1280;
export const FINAL_RENDER_HEIGHT = 720;
export const FINAL_RENDER_SAMPLES = 32;
