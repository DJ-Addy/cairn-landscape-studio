/**
 * Builds the scene shader from its chunks. Preview and final render compile the same source
 * with different quality defines, so the two can never drift apart.
 */
import { HEIGHT_SCALE, HEIGHTMAP_SIZE } from '../scene/constants';
import { assembleShader, type ShaderSource } from './gl';
import commonGlsl from './shaders/common.glsl?raw';
import skyGlsl from './shaders/sky.glsl?raw';
import terrainGlsl from './shaders/terrain.glsl?raw';
import materialGlsl from './shaders/material.glsl?raw';
import shadeGlsl from './shaders/shade.glsl?raw';
import mainGlsl from './shaders/main.glsl?raw';
import fullscreenVert from './shaders/fullscreen.vert?raw';
import compositeFrag from './shaders/composite.frag?raw';
import blocksFrag from './shaders/blocks.frag?raw';

export interface Quality {
  final: boolean;
  /** Primary ray march: step budget, bisection steps, step factor, minimum step. */
  maxSteps: number;
  refineSteps: number;
  stepK: number;
  minStep: number;
  shadowSteps: number;
  waterShadowSteps: number;
  aoTaps: number;
  /** Reflected ray march on the water. */
  reflSteps: number;
  reflK: number;
  reflMinStep: number;
  cloudOctaves: number;
  bumpOctaves: number;
  /** Primary march: largest horizontal advance per step, in heightmap texels (thin spires). */
  marchCap: number;
  /** Shadow march: largest step near the receiver, world units (grows with distance). */
  shadowCap: number;
}

export const PREVIEW_QUALITY: Quality = {
  final: false,
  maxSteps: 200,
  refineSteps: 5,
  stepK: 0.28,
  minStep: 0.0016,
  shadowSteps: 22,
  waterShadowSteps: 12,
  aoTaps: 4,
  reflSteps: 36,
  reflK: 0.6,
  reflMinStep: 0.008,
  cloudOctaves: 4,
  bumpOctaves: 2,
  marchCap: 1.25,
  shadowCap: 0.03,
};

export const FINAL_QUALITY: Quality = {
  final: true,
  maxSteps: 520,
  refineSteps: 8,
  stepK: 0.2,
  minStep: 0.0008,
  shadowSteps: 72,
  waterShadowSteps: 40,
  aoTaps: 10,
  reflSteps: 120,
  reflK: 0.42,
  reflMinStep: 0.003,
  cloudOctaves: 6,
  bumpOctaves: 4,
  marchCap: 1.25,
  shadowCap: 0.016,
};

const f = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

function header(q: Quality): string {
  return [
    '#version 300 es',
    'precision highp float;',
    'precision highp int;',
    'precision highp sampler2D;',
    `#define FINAL ${q.final ? 1 : 0}`,
    `#define STEP_K ${f(q.stepK)}`,
    `#define MIN_STEP ${f(q.minStep)}`,
    `#define REFL_K ${f(q.reflK)}`,
    `#define REFL_MIN_STEP ${f(q.reflMinStep)}`,
    `#define MARCH_CAP ${f(q.marchCap)}`,
    `#define SHADOW_CAP ${f(q.shadowCap)}`,
    `#define HEIGHT_SCALE ${f(HEIGHT_SCALE)}`,
    `#define HMAP_SIZE ${f(HEIGHTMAP_SIZE)}`,
    '',
  ].join('\n');
}

export function sceneFragmentSource(q: Quality): ShaderSource {
  return assembleShader([
    { name: q.final ? 'header(final)' : 'header(preview)', code: header(q) },
    { name: 'common.glsl', code: commonGlsl },
    { name: 'sky.glsl', code: skyGlsl },
    { name: 'terrain.glsl', code: terrainGlsl },
    { name: 'material.glsl', code: materialGlsl },
    { name: 'shade.glsl', code: shadeGlsl },
    { name: 'main.glsl', code: mainGlsl },
  ]);
}

const single = (name: string, code: string): ShaderSource => assembleShader([{ name, code }]);

export const fullscreenVertexSource = (): ShaderSource => single('fullscreen.vert', fullscreenVert);
export const compositeFragmentSource = (): ShaderSource => single('composite.frag', compositeFrag);
export const blocksFragmentSource = (): ShaderSource => single('blocks.frag', blocksFrag);
