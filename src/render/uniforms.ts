/**
 * Scene -> shader uniforms. Everything the scene shader needs about the camera, the sky,
 * the material and the water is computed here once per scene change, as plain data, so a
 * final render can freeze a copy of it.
 */
import { HEIGHT_SCALE, OBJECT_COUNT_MAX } from '../scene/constants';
import { DEFAULT_ATMOSPHERE } from '../scene/defaults';
import { cameraBasis, DEG, sunDirection, type Vec3 } from '../scene/math';
import type { BrushMode, Scene } from '../scene/types';
import { MATERIALS } from '../materials/materials';
import { SKY_PRESETS, type SkyPresetDef } from '../sky/presets';
import { mixRgb, scaleRgb, type RGB } from './color';
import type { Program } from './gl';
import { OBJECT_MATERIAL_DATA, packObjects } from './objectUniforms';

export interface SceneUniforms {
  camPos: Vec3;
  camFwd: Vec3;
  camRight: Vec3;
  camUp: Vec3;
  tanHalfFov: number;

  sunDir: Vec3;
  light: RGB;
  ambient: RGB;
  bounce: RGB;
  glow: RGB;
  zenith: RGB;
  horizon: RGB;
  hazeColor: RGB;
  skyFalloff: number;
  fog: Vec3;
  disc: [number, number, number, number];
  moon: number;
  stars: number;
  cloud: [number, number, number, number];
  cloudLit: RGB;
  cloudShade: RGB;
  /** uGroundFog: x = fog density (0 = none), y = top of the fog layer in world units. */
  groundFog: [number, number];
  exposure: number;

  layerColor: Float32Array;
  layerAlt: Float32Array;
  layerSpec: Float32Array;
  shore: [number, number];
  peak: [number, number];
  cliff: [number, number];
  look: [number, number, number, number];
  look2: [number, number, number];

  water: [number, number, number, number];
  waterDeep: RGB;
  waterShallow: RGB;

  /** Objects (objects spec): how many, their packed fields and the material table (objectUniforms.ts). */
  objCount: number;
  obj: Float32Array;
  objMat: Float32Array;
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
  return t * t * (3 - 2 * t);
};

const luma = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const lightAt = (sky: SkyPresetDef, el: number): RGB => mixRgb(sky.lightHigh, sky.lightLow, 1 - smooth(0, 32, el));

/**
 * Lit side of the clouds. A daylight preset's clouds take on the colour of the sunlight as the
 * sun moves away from the height the preset was composed for (golden decks at a low sun), and
 * sink into their shadow colour once the sun has set instead of glowing white over a dark land.
 */
function cloudLitColor(sky: SkyPresetDef, el: number, day: number): RGB {
  if (sky.moon) return sky.clouds.lit;
  const now = lightAt(sky, el);
  const ref = lightAt(sky, sky.suggested.sun.elevation);
  const kNow = 1 / Math.max(luma(now), 1e-6);
  const kRef = 1 / Math.max(luma(ref), 1e-6);
  const tint = [0, 1, 2].map((i) => 1 + 0.85 * ((now[i] * kNow) / Math.max(ref[i] * kRef, 1e-6) - 1)) as RGB;
  const lit: RGB = [0, 1, 2].map((i) => sky.clouds.lit[i] * Math.max(tint[i], 0.05) * (0.25 + 0.75 * day)) as RGB;
  return mixRgb(scaleRgb(sky.clouds.shade, day), lit, 0.12 + 0.88 * smooth(-5, 3, el));
}

/**
 * Cloud cover at the top of the Clouds slider: a closed sheet for every preset, where only the
 * deck's shading shows the cloud shapes. The shader's threshold (0.72 - 0.46 * cover in
 * cloudLayer) is then 0.10, so with the presets' edge softness the deck is opaque wherever the
 * fbm passes about 0.2, which is everywhere in the measured skies. A cover of 1 (threshold
 * 0.26) left blue holes in about 4 % of the Clear sky, and 1.25 still a few, which did not
 * read as overcast.
 */
export const OVERCAST_COVER = 1.35;

/**
 * The deck's cover for the Clouds slider (atmosphere spec R1): 0 clears the sky, 0.5 is the
 * preset's own deck exactly, 1 is overcast for every preset. Piecewise linear, so the neutral
 * value reproduces today's cover bit for bit.
 */
export function effectiveCloudCover(presetCover: number, coverage: number): number {
  const c = Math.min(Math.max(coverage, 0), 1);
  return c <= 0.5 ? presetCover * (c / 0.5) : presetCover + (OVERCAST_COVER - presetCover) * ((c - 0.5) / 0.5);
}

/**
 * Projection scale of the deck for the Cloud height slider. The deck is a projection by ray
 * direction (cloudLayer), so its height shows as the size of its features: a deck twice as
 * high shows features half the angular size, i.e. twice the scale. 0.5 gives exactly 1, so
 * the neutral value keeps the preset's scale; the range spans about 0.6x (low) to 1.6x (high).
 */
export function cloudAltitudeScale(altitude: number): number {
  const a = Math.min(Math.max(altitude, 0), 1);
  return Math.pow(2, 1.4 * (a - 0.5));
}

/** How much of the sun's direct light a fully closed deck takes off the land (0.9 of it per unit of sky closed). */
const OVERCAST_DIRECT_LOSS = 0.9;
/** How much brighter the sky light gets under it: a grey sheet is a big, even lamp. */
const OVERCAST_SKY_GAIN = 0.5;

/**
 * The light under the deck as the Clouds slider closes it past the preset's own (atmosphere
 * spec R1.7): `closed` is the share of the sky covered beyond the preset's deck, 0 at or below
 * the neutral 0.5 (every preset keeps the light it was composed with, so old links render as
 * before) and 1 - the preset's cover at 1. The direct sun (and the light it bounces off the
 * ground) fades with it and the sky light grows, so cast shadows soften and glints dim as the
 * sky closes: Clear at 100 % keeps 44 % of its sun, Storm, already overcast, 89 %.
 */
export function overcastLight(presetCover: number, coverage: number): { direct: number; sky: number } {
  const c = Math.min(Math.max(coverage, 0), 1);
  const closed = Math.max(0, (c - 0.5) / 0.5) * (1 - Math.min(Math.max(presetCover, 0), 1));
  return { direct: 1 - OVERCAST_DIRECT_LOSS * closed, sky: 1 + OVERCAST_SKY_GAIN * closed };
}

export function buildSceneUniforms(scene: Scene): SceneUniforms {
  const basis = cameraBasis(scene.camera);
  const sky = SKY_PRESETS[scene.sky.preset] ?? SKY_PRESETS.clear;
  const mat = MATERIALS[scene.material.id] ?? MATERIALS.alpine;
  const el = scene.sky.sun.elevation;
  const haze = Math.min(Math.max(scene.sky.haze, 0), 1);

  // How low the light is (0 high, 1 at the horizon) and whether it is up at all.
  const low = 1 - smooth(0, 32, el);
  const up = smooth(-3.5, 2, el);
  // Daylight presets darken towards twilight when the sun is dragged under the horizon.
  const day = sky.moon ? 1 : 0.22 + 0.78 * smooth(-4, 16, el);

  // Clouds and ground fog (atmosphere spec). Old scenes and links are filled with the neutral
  // DEFAULT_ATMOSPHERE by normalizeScene, which gives back the preset's own deck, its own light
  // and no fog.
  const atm = scene.sky.atmosphere ?? DEFAULT_ATMOSPHERE;
  const shade = overcastLight(sky.clouds.cover, atm.clouds.coverage);

  const light = scaleRgb(mixRgb(sky.lightHigh, sky.lightLow, low), up * shade.direct);
  const glow = scaleRgb(sky.glow, (1 + sky.lowGlow * low) * (sky.moon ? 1 : 0.35 + 0.65 * up));
  const ambient = scaleRgb(sky.ambient, day * shade.sky);
  const bounce = scaleRgb(sky.bounce, up * (sky.moon ? 1 : day) * shade.direct);

  const horizon = scaleRgb(sky.horizon, day);
  const hazeColor = scaleRgb(sky.hazeColor, day);

  const density = sky.hazeDensity[0] + (sky.hazeDensity[1] - sky.hazeDensity[0]) * Math.pow(haze, 1.5);
  const fog: Vec3 = [density, 1 / sky.hazeHeight, density * sky.hazeHeight * 0.05 + 0.002];

  const cosR = sky.discRadius > 0 ? Math.cos(sky.discRadius * DEG) : 2;
  const discScale = sky.moon ? 1 : up;

  const cover = effectiveCloudCover(sky.clouds.cover, atm.clouds.coverage);
  const cloudScale = sky.clouds.scale * cloudAltitudeScale(atm.clouds.altitude);
  const fogDensity = Math.min(Math.max(atm.fog.density, 0), 1);
  const fogTop = Math.min(Math.max(atm.fog.height, 0), 1) * HEIGHT_SCALE;

  const flat = (pick: (i: number) => number[]) => new Float32Array([0, 1, 2, 3].flatMap(pick));

  return {
    camPos: basis.position,
    camFwd: basis.forward,
    camRight: basis.right,
    camUp: basis.up,
    tanHalfFov: basis.tanHalfFov,

    sunDir: sunDirection(scene.sky.sun),
    light,
    ambient,
    bounce,
    glow,
    zenith: scaleRgb(sky.zenith, day),
    horizon,
    hazeColor,
    skyFalloff: sky.falloff,
    fog,
    disc: [sky.disc[0] * discScale, sky.disc[1] * discScale, sky.disc[2] * discScale, cosR],
    moon: sky.moon ? 1 : 0,
    stars: sky.stars * (sky.moon ? 1 : 1 - smooth(-4, 3, el)),
    cloud: [cover, sky.clouds.softness, cloudScale, sky.clouds.stretch],
    cloudLit: cloudLitColor(sky, el, day),
    cloudShade: scaleRgb(sky.clouds.shade, day),
    groundFog: [fogDensity, fogTop],
    exposure: sky.exposure,

    layerColor: flat((i) => mat.layers[i].color),
    layerAlt: flat((i) => mat.layers[i].alt),
    layerSpec: flat((i) => [mat.layers[i].spec, mat.layers[i].gloss]),
    shore: mat.blend.shore,
    peak: mat.blend.peak,
    cliff: mat.blend.cliff,
    look: [mat.look.strata, mat.look.speckle, mat.look.breakup, mat.look.snow],
    look2: [mat.look.sheen, mat.look.wobble, mat.look.bump],

    water: [scene.water.enabled ? 1 : 0, scene.water.level * HEIGHT_SCALE, 0, 0],
    waterDeep: sky.water.deep,
    waterShallow: sky.water.shallow,

    objCount: Math.min(scene.objects?.length ?? 0, OBJECT_COUNT_MAX),
    obj: packObjects(scene.objects ?? []),
    objMat: OBJECT_MATERIAL_DATA,
  };
}

export function applySceneUniforms(p: Program, u: SceneUniforms): void {
  const gl = p.gl;
  const v3 = (name: string, v: readonly number[]) => gl.uniform3f(p.loc(name), v[0], v[1], v[2]);
  const v1 = (name: string, x: number) => gl.uniform1f(p.loc(name), x);
  v3('uCamPos', u.camPos);
  v3('uCamFwd', u.camFwd);
  v3('uCamRight', u.camRight);
  v3('uCamUp', u.camUp);
  v1('uTanHalfFov', u.tanHalfFov);

  v3('uSunDir', u.sunDir);
  v3('uLight', u.light);
  v3('uAmbient', u.ambient);
  v3('uBounce', u.bounce);
  v3('uGlow', u.glow);
  v3('uZenith', u.zenith);
  v3('uHorizon', u.horizon);
  v3('uHazeColor', u.hazeColor);
  v1('uSkyFalloff', u.skyFalloff);
  v3('uFog', u.fog);
  gl.uniform4fv(p.loc('uDisc'), u.disc);
  v1('uMoon', u.moon);
  v1('uStars', u.stars);
  gl.uniform4fv(p.loc('uCloud'), u.cloud);
  v3('uCloudLit', u.cloudLit);
  v3('uCloudShade', u.cloudShade);
  gl.uniform2fv(p.loc('uGroundFog'), u.groundFog);
  v1('uExposure', u.exposure);

  gl.uniform3fv(p.loc('uLayerColor'), u.layerColor);
  gl.uniform3fv(p.loc('uLayerAlt'), u.layerAlt);
  gl.uniform2fv(p.loc('uLayerSpec'), u.layerSpec);
  gl.uniform2fv(p.loc('uShore'), u.shore);
  gl.uniform2fv(p.loc('uPeak'), u.peak);
  gl.uniform2fv(p.loc('uCliff'), u.cliff);
  gl.uniform4fv(p.loc('uLook'), u.look);
  gl.uniform3fv(p.loc('uLook2'), u.look2);

  gl.uniform4fv(p.loc('uWater'), u.water);
  v3('uWaterDeep', u.waterDeep);
  v3('uWaterShallow', u.waterShallow);

  // Only the objects programs declare these; a null location (the plain programs) is ignored.
  const objCount = p.loc('uObjCount');
  if (objCount) {
    gl.uniform1i(objCount, u.objCount);
    gl.uniform4fv(p.loc('uObj'), u.obj);
    gl.uniform4fv(p.loc('uObjMat'), u.objMat);
  }
}

/** What the ring on the ground marks: a brush, or the selected object's base ('select', objects spec R8.8). */
export type CursorMode = BrushMode | 'select';

export interface BrushCursor {
  u: number;
  v: number;
  /** Radius in heightmap texels. */
  radius: number;
  mode: CursorMode;
  /**
   * 'select' only: world y of the horizontal plane the ring lies on (the selected object's base),
   * so it rings the object on any ground (the objects program; without it, or in the plain
   * program, the ring lies on the ground like a brush's).
   */
  y?: number;
}

const BRUSH_COLORS: Record<CursorMode, RGB> = {
  raise: [1.0, 0.68, 0.22],
  lower: [0.36, 0.72, 1.0],
  smooth: [0.96, 0.97, 1.0],
  // A paler gold than Raise: the selection, never shown with a brush (the Objects page orbits).
  select: [1.0, 0.86, 0.5],
};

export function applyBrushUniforms(p: Program, c: BrushCursor | null): void {
  const gl = p.gl;
  if (!c) {
    gl.uniform4f(p.loc('uBrush'), 0, 0, 0, 0);
    return;
  }
  const onPlane = c.mode === 'select' && c.y !== undefined && Number.isFinite(c.y);
  gl.uniform4f(p.loc('uBrush'), c.u, c.v, c.radius, onPlane ? 2 : 1);
  // Only the objects programs declare it; a null location (the plain programs) is ignored.
  if (onPlane) gl.uniform1f(p.loc('uSelectY'), c.y!);
  const col = BRUSH_COLORS[c.mode] ?? BRUSH_COLORS.raise;
  gl.uniform3f(p.loc('uBrushColor'), col[0], col[1], col[2]);
}
