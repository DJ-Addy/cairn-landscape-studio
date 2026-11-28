/**
 * Scene -> shader uniforms. Everything the scene shader needs about the camera, the sky,
 * the material and the water is computed here once per scene change, as plain data, so a
 * final render can freeze a copy of it.
 */
import { HEIGHT_SCALE } from '../scene/constants';
import { cameraBasis, DEG, sunDirection, type Vec3 } from '../scene/math';
import type { BrushMode, Scene } from '../scene/types';
import { MATERIALS } from '../materials/materials';
import { SKY_PRESETS, type SkyPresetDef } from '../sky/presets';
import { mixRgb, scaleRgb, type RGB } from './color';
import type { Program } from './gl';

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

  const light = scaleRgb(mixRgb(sky.lightHigh, sky.lightLow, low), up);
  const glow = scaleRgb(sky.glow, (1 + sky.lowGlow * low) * (sky.moon ? 1 : 0.35 + 0.65 * up));
  const ambient = scaleRgb(sky.ambient, day);
  const bounce = scaleRgb(sky.bounce, up * (sky.moon ? 1 : day));

  const horizon = scaleRgb(sky.horizon, day);
  const hazeColor = scaleRgb(sky.hazeColor, day);

  const density = sky.hazeDensity[0] + (sky.hazeDensity[1] - sky.hazeDensity[0]) * Math.pow(haze, 1.5);
  const fog: Vec3 = [density, 1 / sky.hazeHeight, density * sky.hazeHeight * 0.05 + 0.002];

  const cosR = sky.discRadius > 0 ? Math.cos(sky.discRadius * DEG) : 2;
  const discScale = sky.moon ? 1 : up;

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
    cloud: [sky.clouds.cover, sky.clouds.softness, sky.clouds.scale, sky.clouds.stretch],
    cloudLit: cloudLitColor(sky, el, day),
    cloudShade: scaleRgb(sky.clouds.shade, day),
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
}

export interface BrushCursor {
  u: number;
  v: number;
  /** Radius in heightmap texels. */
  radius: number;
  mode: BrushMode;
}

const BRUSH_COLORS: Record<BrushMode, RGB> = {
  raise: [1.0, 0.68, 0.22],
  lower: [0.36, 0.72, 1.0],
  smooth: [0.96, 0.97, 1.0],
};

export function applyBrushUniforms(p: Program, c: BrushCursor | null): void {
  const gl = p.gl;
  if (!c) {
    gl.uniform4f(p.loc('uBrush'), 0, 0, 0, 0);
    return;
  }
  gl.uniform4f(p.loc('uBrush'), c.u, c.v, c.radius, 1);
  const col = BRUSH_COLORS[c.mode] ?? BRUSH_COLORS.raise;
  gl.uniform3f(p.loc('uBrushColor'), col[0], col[1], col[2]);
}
