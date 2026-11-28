/**
 * Terrain materials. Each material is four layers blended by height and slope
 * (see blend.ts, mirrored line for line in src/render/shaders/material.glsl):
 *
 *   layer 0  shore  low ground and the infinite plane around the tile
 *   layer 1  mid    the body of the terrain
 *   layer 2  high   peaks and high plateaus
 *   layer 3  cliff  steep faces at any height
 *
 * Colours are linear RGB in [0, 1]. The `look` block drives the procedural detail the
 * shader adds on top of the blend (strata, speckle, snow on flat ground …); it never
 * changes the blend weights themselves.
 */
import type { MaterialId } from '../scene/types';
import { cssColor, scaleRgb, type RGB } from '../render/color';

export interface MaterialLayer {
  /** Base albedo, linear RGB. */
  color: RGB;
  /** Second albedo the procedural detail mixes towards (grass breakup, rock veins …). */
  alt: RGB;
  /** Specular strength 0..1 (wet sand, polished rock, ice). */
  spec: number;
  /** Specular tightness, Blinn-Phong exponent. */
  gloss: number;
}

export interface MaterialBlend {
  /** Height band (heightmap units) where shore turns into mid. */
  shore: [number, number];
  /** Height band where mid turns into high. */
  peak: [number, number];
  /** Slope band (1 - normal.y) where any layer turns into cliff. */
  cliff: [number, number];
}

export interface MaterialLook {
  /** Strength of horizontal strata bands on the cliff and mid layers (sandstone, mesas). */
  strata: number;
  /** Fine speckle in the albedo (granite, basalt grit). */
  speckle: number;
  /** Large-scale patchiness between color and alt (grass breakup, lichen). */
  breakup: number;
  /** Extra snow that settles on flat ground above the peak band (0 = none). */
  snow: number;
  /** Iridescent sheen strength, used by moonstone. */
  sheen: number;
  /** How far the noise perturbs height and slope before blending (organic band edges). */
  wobble: number;
  /** Strength of the bump detail added to the shading normal. */
  bump: number;
}

export interface MaterialDef {
  id: MaterialId;
  label: string;
  /** One line for tooltips. */
  description: string;
  /**
   * CSS background that reads as a small shaded sphere of this material. Designed for a
   * round element (border-radius: 50%); the sphere fills the element's inscribed circle.
   */
  swatch: string;
  layers: [MaterialLayer, MaterialLayer, MaterialLayer, MaterialLayer];
  blend: MaterialBlend;
  look: MaterialLook;
}

const layer = (color: RGB, alt: RGB, spec = 0.04, gloss = 24): MaterialLayer => ({ color, alt, spec, gloss });

type MaterialSpec = Omit<MaterialDef, 'swatch'>;

const SPECS: Record<MaterialId, MaterialSpec> = {
  alpine: {
    id: 'alpine',
    label: 'Alpine',
    description: 'Shingle shores, green meadows, granite cliffs and snowy peaks',
    layers: [
      layer([0.36, 0.31, 0.22], [0.26, 0.24, 0.2], 0.06, 30),
      layer([0.045, 0.105, 0.028], [0.12, 0.115, 0.045], 0.02, 12),
      layer([0.86, 0.89, 0.95], [0.66, 0.72, 0.84], 0.22, 40),
      layer([0.2, 0.175, 0.15], [0.1, 0.093, 0.088], 0.08, 28),
    ],
    blend: { shore: [0.07, 0.13], peak: [0.5, 0.62], cliff: [0.3, 0.46] },
    look: { strata: 0.1, speckle: 0.5, breakup: 0.75, snow: 0.9, sheen: 0, wobble: 1, bump: 0.9 },
  },
  sandstone: {
    id: 'sandstone',
    label: 'Sandstone',
    description: 'Pale sand washes, banded red rock and cream caprock mesas',
    layers: [
      layer([0.56, 0.4, 0.23], [0.47, 0.31, 0.17], 0.05, 18),
      layer([0.62, 0.25, 0.09], [0.72, 0.36, 0.15], 0.03, 14),
      layer([0.78, 0.58, 0.36], [0.68, 0.44, 0.24], 0.04, 16),
      layer([0.46, 0.14, 0.05], [0.7, 0.34, 0.14], 0.05, 20),
    ],
    blend: { shore: [0.06, 0.14], peak: [0.58, 0.72], cliff: [0.24, 0.4] },
    look: { strata: 1, speckle: 0.25, breakup: 0.4, snow: 0, sheen: 0, wobble: 0.7, bump: 0.7 },
  },
  basalt: {
    id: 'basalt',
    label: 'Basalt',
    description: 'Black sand, mossy lava fields and ash-grey volcanic peaks',
    layers: [
      layer([0.035, 0.033, 0.03], [0.07, 0.06, 0.05], 0.3, 60),
      layer([0.06, 0.085, 0.035], [0.11, 0.1, 0.085], 0.05, 20),
      layer([0.21, 0.2, 0.19], [0.36, 0.33, 0.3], 0.06, 22),
      layer([0.022, 0.022, 0.026], [0.055, 0.047, 0.043], 0.12, 40),
    ],
    blend: { shore: [0.05, 0.1], peak: [0.48, 0.66], cliff: [0.26, 0.42] },
    look: { strata: 0.35, speckle: 1, breakup: 0.6, snow: 0.35, sheen: 0, wobble: 0.8, bump: 1 },
  },
  tundra: {
    id: 'tundra',
    label: 'Tundra',
    description: 'Grey gravel, ochre lichen flats, slate cliffs and drifted snow',
    layers: [
      layer([0.22, 0.21, 0.19], [0.14, 0.14, 0.13], 0.06, 26),
      layer([0.33, 0.27, 0.12], [0.2, 0.22, 0.12], 0.02, 10),
      layer([0.8, 0.84, 0.9], [0.55, 0.6, 0.68], 0.18, 36),
      layer([0.15, 0.16, 0.17], [0.24, 0.24, 0.25], 0.07, 26),
    ],
    blend: { shore: [0.06, 0.12], peak: [0.38, 0.52], cliff: [0.28, 0.44] },
    look: { strata: 0.25, speckle: 0.6, breakup: 1, snow: 1, sheen: 0, wobble: 1.2, bump: 0.8 },
  },
  moonstone: {
    id: 'moonstone',
    label: 'Moonstone',
    description: 'Lavender dust, silver regolith and opalescent crystal ridges',
    layers: [
      layer([0.36, 0.33, 0.44], [0.27, 0.25, 0.35], 0.08, 30),
      layer([0.36, 0.39, 0.46], [0.27, 0.3, 0.38], 0.1, 30),
      layer([0.82, 0.84, 0.92], [0.62, 0.76, 0.9], 0.45, 70),
      layer([0.13, 0.15, 0.24], [0.26, 0.2, 0.36], 0.35, 60),
    ],
    blend: { shore: [0.06, 0.16], peak: [0.52, 0.7], cliff: [0.3, 0.48] },
    look: { strata: 0.3, speckle: 0.45, breakup: 0.5, snow: 0, sheen: 1, wobble: 0.9, bump: 0.6 },
  },
};

/**
 * A shaded-sphere swatch: the four layers as crisp bands (peak cap, cliff seam, body, shore),
 * under a highlight and a soft terminator.
 */
function sphereSwatch(m: MaterialSpec): string {
  const [shore, mid, high, cliff] = m.layers;
  // Albedos are dark by nature; show them as they look in sunlight.
  const lit = (c: RGB) => cssColor(scaleRgb(c, 2.2));
  const highlight =
    'radial-gradient(circle closest-side at 33% 27%, rgba(255,255,255,0.7) 0%, rgba(255,255,255,0.18) 14%, rgba(255,255,255,0) 30%)';
  const shade =
    'radial-gradient(circle closest-side at 42% 36%, rgba(0,0,0,0) 0%, rgba(0,0,0,0) 38%, rgba(0,0,0,0.3) 78%, rgba(0,0,0,0.62) 100%)';
  const bands =
    `linear-gradient(168deg, ${lit(high.color)} 0% 22%, ${lit(cliff.color)} 22% 30%, ${lit(mid.color)} 30% 50%, ` +
    `${lit(mid.alt)} 50% 62%, ${lit(cliff.alt)} 62% 68%, ${lit(shore.color)} 68% 100%)`;
  return `${highlight}, ${shade}, ${bands}`;
}

export const MATERIALS: Record<MaterialId, MaterialDef> = Object.fromEntries(
  Object.entries(SPECS).map(([id, spec]) => [id, { ...spec, swatch: sphereSwatch(spec) }]),
) as Record<MaterialId, MaterialDef>;
