/**
 * The Cairn scene model.
 *
 * One plain JSON object holds everything needed to reproduce a frame:
 * terrain seed + preset + brush strokes, sky, sun, haze, material, water and camera.
 * The whole object serializes into the share link, so every field must be JSON-safe
 * (no typed arrays, no class instances, no NaN/Infinity, no -0).
 *
 * Scenes are treated as immutable values: never mutate a Scene in place, always
 * build a new object (structural sharing is fine) so reference checks detect changes.
 */

export const SCENE_VERSION = 1 as const;

/** Terrain presets. Each preset is a recipe for fractal noise (see src/terrain/presets.ts). */
export type TerrainPresetId = 'peaks' | 'mesa' | 'dunes' | 'archipelago' | 'canyon';
export const TERRAIN_PRESET_IDS: readonly TerrainPresetId[] = ['peaks', 'mesa', 'dunes', 'archipelago', 'canyon'];

/** Sky presets. 'clear' is the default daytime look; dusk, storm and bloodMoon are the PRD presets. */
export type SkyPresetId = 'clear' | 'dusk' | 'storm' | 'bloodMoon';
export const SKY_PRESET_IDS: readonly SkyPresetId[] = ['clear', 'dusk', 'storm', 'bloodMoon'];

/** Terrain materials: each blends four layers by height and slope (see src/materials). */
export type MaterialId = 'alpine' | 'sandstone' | 'basalt' | 'tundra' | 'moonstone';
export const MATERIAL_IDS: readonly MaterialId[] = ['alpine', 'sandstone', 'basalt', 'tundra', 'moonstone'];

/**
 * Primitive objects (objects spec). Kinds and finishes are ids; their labels live in
 * src/objects (shapes.ts, materials.ts), never in the scene.
 */
export type ObjectKind = 'sphere' | 'cube' | 'cylinder' | 'cone' | 'torus' | 'cairn';
export const OBJECT_KINDS: readonly ObjectKind[] = ['sphere', 'cube', 'cylinder', 'cone', 'torus', 'cairn'];

export type ObjectMaterialId = 'mirrorChrome' | 'clearGlass' | 'gold' | 'polishedStone' | 'matteClay' | 'checker';
export const OBJECT_MATERIAL_IDS: readonly ObjectMaterialId[] = [
  'mirrorChrome',
  'clearGlass',
  'gold',
  'polishedStone',
  'matteClay',
  'checker',
];

export type BrushMode = 'raise' | 'lower' | 'smooth';
export const BRUSH_MODES: readonly BrushMode[] = ['raise', 'lower', 'smooth'];

/**
 * One committed brush stroke. Replaying strokes in order over the generated base
 * heightmap reproduces the sculpted terrain exactly.
 */
export interface BrushStroke {
  mode: BrushMode;
  /** Brush radius in heightmap texels. Integer in [BRUSH_RADIUS_MIN, BRUSH_RADIUS_MAX]. */
  radius: number;
  /** Brush strength. Multiple of 0.01 in [BRUSH_STRENGTH_MIN, BRUSH_STRENGTH_MAX]. */
  strength: number;
  /**
   * Dab centres as a flat list [x0, y0, x1, y1, ...] of integer texel coordinates
   * in [0, HEIGHTMAP_SIZE - 1]. x indexes columns (world +x), y indexes rows (world +z).
   */
  points: number[];
}

/**
 * Shape controls for the generated terrain (terrain-shaping spec). DEFAULT_SHAPE leaves the
 * terrain exactly as the preset makes it. Key order is the link's byte order: never reorder.
 */
export interface TerrainShapeState {
  /** Fine-detail gain: 0 smooth, 1 as generated, 2 twice as rough. 0.01 grid. */
  roughness: number;
  /** Erosion amount: 0 none, 1 strongest. 0.01 grid. */
  erosion: number;
  /** Number of terrace steps, integer, 0 = off. */
  terraces: number;
  /** How flat the terraces are ("Flatten" in the interface): 0 no terracing, 1 fully flat treads. 0.01 grid. */
  terraceStrength: number;
}

export interface TerrainState {
  /** Unsigned 32-bit integer seed. Same seed + preset + shape => same base heightmap. */
  seed: number;
  preset: TerrainPresetId;
  strokes: BrushStroke[];
  /**
   * Always present in memory (normalizeScene fills it from DEFAULT_SHAPE for older links); a
   * share link leaves it out while it equals the default (see encodeScene). Last, so the keys
   * before it keep their link order.
   */
  shape: TerrainShapeState;
}

/**
 * Sun position in degrees. Direction *towards* the sun:
 *   (sin(az)·cos(el), sin(el), cos(az)·cos(el))
 * i.e. azimuth 0 points to world +z, 90 to world +x. Same convention as the camera yaw,
 * so sun.azimuth === camera.yaw puts the sun directly behind the camera.
 */
export interface SunState {
  azimuth: number; // [0, 360)
  elevation: number; // [SUN_ELEVATION_MIN, SUN_ELEVATION_MAX]
}

/**
 * Clouds and ground fog on top of the sky preset (atmosphere spec). Every value is in [0, 1]
 * on the 0.001 grid. DEFAULT_ATMOSPHERE is neutral: the preset's own cloud deck and no fog, so
 * a scene at the default renders exactly as it did before the atmosphere controls existed.
 */
export interface AtmosphereState {
  clouds: {
    /** Cloud cover relative to the preset's deck: 0 clear, 0.5 the preset's own deck, 1 overcast. */
    coverage: number;
    /** Apparent height of the deck: 0 low and close (big clouds), 0.5 the preset's, 1 high and far. */
    altitude: number;
  };
  fog: {
    /** Ground fog thickness: 0 none, 1 dense (never fully opaque). */
    density: number;
    /** Top of the fog layer in heightmap units (world y = height * HEIGHT_SCALE). */
    height: number;
  };
}

export interface SkyState {
  preset: SkyPresetId;
  sun: SunState;
  /** Atmospheric haze density, 0 = crystal clear, 1 = thick haze. */
  haze: number;
  /**
   * Clouds and ground fog. Always present in memory (normalizeScene fills it from
   * DEFAULT_ATMOSPHERE for older links); a share link leaves it out while it equals the
   * default, so default scenes keep their original link (see encodeScene).
   */
  atmosphere: AtmosphereState;
}

export interface MaterialState {
  id: MaterialId;
}

export interface WaterState {
  enabled: boolean;
  /** Water level in heightmap units [0, 1] (world y = level * HEIGHT_SCALE). */
  level: number;
}

/**
 * Orbit camera around the terrain centre (0, CAMERA_TARGET_Y, 0). Angles in degrees.
 * Camera position = target + distance · (sin(yaw)·cos(pitch), sin(pitch), cos(yaw)·cos(pitch)).
 */
export interface CameraState {
  yaw: number; // [0, 360)
  pitch: number; // [CAMERA_PITCH_MIN, CAMERA_PITCH_MAX]
  distance: number; // [CAMERA_DISTANCE_MIN, CAMERA_DISTANCE_MAX]
  fov: number; // vertical field of view, [CAMERA_FOV_MIN, CAMERA_FOV_MAX]
}

/**
 * One placed object. Key order is the link's byte order: never reorder or rename a key
 * (GOLDEN_OBJECTS_PAYLOAD in serialize.test.ts pins them).
 */
export interface SceneObject {
  kind: ObjectKind;
  material: ObjectMaterialId;
  /** Terrain uv [0, 1] on the 0.001 grid; world x = 2u - 1. */
  u: number;
  /** Terrain uv [0, 1] on the 0.001 grid; world z = 2v - 1. */
  v: number;
  /** World units above the terrain under (u, v), [OBJECT_LIFT_MIN, OBJECT_LIFT_MAX], 0.001 grid. */
  lift: number;
  /** World units, [OBJECT_SIZE_MIN, OBJECT_SIZE_MAX], 0.001 grid (a sphere's radius). */
  size: number;
  /** Turn about the vertical axis in degrees [0, 360), 0.1 grid; same sense as the camera yaw. */
  yaw: number;
}

export interface Scene {
  v: typeof SCENE_VERSION;
  terrain: TerrainState;
  sky: SkyState;
  material: MaterialState;
  water: WaterState;
  camera: CameraState;
  /**
   * Placed objects, at most OBJECT_COUNT_MAX, in draw order. Always present in memory ([] in
   * DEFAULT_SCENE; normalizeScene fills it for older links); a share link leaves it out while
   * it is empty, so scenes without objects keep their original link (see encodeScene).
   */
  objects: SceneObject[];
}

/** Axis-aligned rectangle of heightmap texels that changed (inclusive min, exclusive max). */
export interface DirtyRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
