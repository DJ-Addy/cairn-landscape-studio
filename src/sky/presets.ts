/**
 * Sky presets: the sky dome, the light (sun or moon), the haze colour and the clouds.
 *
 * Colours are linear RGB. Light colours are radiance and may exceed 1. The renderer turns a
 * preset plus the scene's sun position and haze slider into shader uniforms (see
 * src/render/uniforms.ts); the UI only needs id, label, swatch and suggested.
 */
import type { AtmosphereState, SkyPresetId, SunState } from '../scene/types';
import { cssColor, mixRgb, type RGB } from '../render/color';

export interface SkyClouds {
  /** Fraction of the sky covered, 0..1. */
  cover: number;
  /** Edge softness, 0 (hard) .. 1 (very soft). */
  softness: number;
  /** Feature size; larger values give smaller clouds. */
  scale: number;
  /** Lit colour (linear, may exceed 1). */
  lit: RGB;
  /** Colour of the shaded underside. */
  shade: RGB;
  /** Streakiness: stretches the noise along one axis (cirrus at dusk). */
  stretch: number;
}

export interface SkyPresetDef {
  id: SkyPresetId;
  label: string;
  description: string;
  /** CSS background for a small dome tile in the UI. */
  swatch: string;
  /**
   * Applied by the UI when the user picks this preset. The azimuth is composed for the default
   * camera (DEFAULT_SCENE.camera.yaw); the app turns it with the current view so the light
   * keeps the same place in the frame (see suggestedSun in src/app/skySun.ts). The atmosphere
   * (clouds and ground fog) is applied with them, in the same undo step (withSkyPreset).
   */
  suggested: { sun: SunState; haze: number; atmosphere: AtmosphereState };
  /**
   * The light is composed to sit inside the frame (the blood moon). When picked, its elevation
   * also drops as the camera tilts down, so the disc stays in view.
   */
  framed?: boolean;

  /** Sky colour straight up. */
  zenith: RGB;
  /** Sky colour just above the horizon haze band. */
  horizon: RGB;
  /** How quickly the horizon colour gives way to the zenith colour (bigger = thinner horizon band). */
  falloff: number;
  /** Aerial perspective colour; the horizon itself fades into this. */
  hazeColor: RGB;
  /** Haze density (per world unit at ground level) at haze slider 0 and 1. */
  hazeDensity: [number, number];
  /** Haze scale height in world units (the terrain is 0.42 tall). */
  hazeHeight: number;

  /** Direct light radiance with the light source high in the sky. */
  lightHigh: RGB;
  /** Direct light radiance with the light source at the horizon. */
  lightLow: RGB;
  /** Sky (ambient) light from the upper hemisphere. */
  ambient: RGB;
  /** Light bounced off the ground, multiplied by the surface albedo. */
  bounce: RGB;
  /** Forward-scattered glow around the light source, in the sky and in the haze. */
  glow: RGB;
  /** Extra glow multiplier when the light source is near the horizon. */
  lowGlow: number;

  /** Angular radius of the visible disc, degrees. */
  discRadius: number;
  /** Disc radiance. */
  disc: RGB;
  /** True draws a cratered moon (no bloom) instead of a blazing sun. */
  moon: boolean;
  /** Star field brightness, 0 = none. */
  stars: number;
  clouds: SkyClouds;

  /** Exposure multiplier before tone mapping. */
  exposure: number;
  /** Water body colours: deep (absorbed) and shallow (scattered). */
  water: { deep: RGB; shallow: RGB };
}

type SkySpec = Omit<SkyPresetDef, 'swatch'>;

const SPECS: Record<SkyPresetId, SkySpec> = {
  clear: {
    id: 'clear',
    label: 'Clear',
    description: 'Deep blue zenith, a luminous horizon and a warm afternoon sun',
    // The neutral atmosphere: Clear keeps its drifting deck, and picking it restores the opening shot.
    suggested: {
      sun: { azimuth: 170, elevation: 12 },
      haze: 0.2,
      atmosphere: { clouds: { coverage: 0.5, altitude: 0.5 }, fog: { density: 0, height: 0.3 } },
    },
    zenith: [0.012, 0.062, 0.45],
    horizon: [0.24, 0.47, 0.95],
    falloff: 5.0,
    hazeColor: [0.5, 0.67, 0.95],
    hazeDensity: [0.02, 1.1],
    hazeHeight: 0.5,
    lightHigh: [3.5, 2.95, 2.15],
    lightLow: [3.0, 1.45, 0.55],
    ambient: [0.27, 0.38, 0.68],
    bounce: [0.4, 0.32, 0.22],
    glow: [0.5, 0.42, 0.3],
    lowGlow: 1.6,
    discRadius: 0.75,
    disc: [60, 54, 44],
    moon: false,
    stars: 0,
    clouds: {
      cover: 0.38,
      softness: 0.32,
      scale: 1.0,
      lit: [1.3, 1.27, 1.22],
      shade: [0.42, 0.5, 0.68],
      stretch: 1.4,
    },
    exposure: 0.62,
    water: { deep: [0.003, 0.026, 0.085], shallow: [0.03, 0.2, 0.24] },
  },
  dusk: {
    id: 'dusk',
    label: 'Dusk',
    description: 'Amber fading to violet, a low orange sun and long shadows',
    // Its own streaky deck, a little lower, and a light mist settling in the valleys.
    suggested: {
      sun: { azimuth: 36, elevation: 5 },
      haze: 0.45,
      atmosphere: { clouds: { coverage: 0.5, altitude: 0.4 }, fog: { density: 0.2, height: 0.25 } },
    },
    zenith: [0.025, 0.025, 0.11],
    horizon: [0.46, 0.2, 0.26],
    falloff: 3.4,
    hazeColor: [0.4, 0.2, 0.27],
    hazeDensity: [0.03, 1.1],
    hazeHeight: 0.45,
    lightHigh: [3.0, 1.7, 0.8],
    lightLow: [3.3, 1.15, 0.32],
    ambient: [0.16, 0.12, 0.24],
    bounce: [0.32, 0.15, 0.07],
    glow: [1.0, 0.4, 0.09],
    lowGlow: 0.9,
    discRadius: 1.1,
    disc: [30, 12, 3],
    moon: false,
    stars: 0.15,
    clouds: {
      cover: 0.4,
      softness: 0.3,
      scale: 0.8,
      lit: [1.25, 0.52, 0.22],
      shade: [0.16, 0.07, 0.13],
      stretch: 3.4,
    },
    exposure: 0.72,
    water: { deep: [0.006, 0.005, 0.02], shallow: [0.05, 0.035, 0.06] },
  },
  storm: {
    id: 'storm',
    label: 'Storm',
    description: 'Heavy slate cloud, cold light breaking through and rolling haze',
    // Near-total overcast on a low deck, with moderate fog in the valleys.
    suggested: {
      sun: { azimuth: 100, elevation: 38 },
      haze: 0.45,
      atmosphere: { clouds: { coverage: 0.9, altitude: 0.3 }, fog: { density: 0.4, height: 0.35 } },
    },
    zenith: [0.04, 0.045, 0.06],
    horizon: [0.42, 0.43, 0.44],
    falloff: 3.0,
    hazeColor: [0.2, 0.23, 0.27],
    hazeDensity: [0.05, 1.3],
    hazeHeight: 0.55,
    lightHigh: [1.35, 1.42, 1.55],
    lightLow: [1.3, 1.0, 0.75],
    ambient: [0.26, 0.3, 0.36],
    bounce: [0.1, 0.1, 0.1],
    glow: [0.1, 0.11, 0.12],
    lowGlow: 1,
    discRadius: 0,
    disc: [0, 0, 0],
    moon: false,
    stars: 0,
    clouds: {
      cover: 0.88,
      softness: 0.5,
      scale: 0.65,
      lit: [0.25, 0.27, 0.31],
      shade: [0.03, 0.034, 0.044],
      stretch: 1.2,
    },
    exposure: 0.72,
    water: { deep: [0.008, 0.016, 0.02], shallow: [0.04, 0.065, 0.065] },
  },
  bloodMoon: {
    id: 'bloodMoon',
    label: 'Blood Moon',
    description: 'A crimson night under a huge dim red moon and faint stars',
    // Thin high cloud and still night air: no fog.
    suggested: {
      sun: { azimuth: 285, elevation: 8 },
      haze: 0.3,
      atmosphere: { clouds: { coverage: 0.3, altitude: 0.6 }, fog: { density: 0, height: 0.3 } },
    },
    framed: true,
    zenith: [0.0016, 0.0006, 0.0018],
    horizon: [0.045, 0.006, 0.006],
    falloff: 3.4,
    hazeColor: [0.05, 0.007, 0.007],
    hazeDensity: [0.03, 1.0],
    hazeHeight: 0.4,
    lightHigh: [1.0, 0.17, 0.08],
    lightLow: [0.95, 0.14, 0.06],
    ambient: [0.035, 0.012, 0.018],
    bounce: [0.05, 0.008, 0.005],
    glow: [0.1, 0.012, 0.007],
    lowGlow: 1,
    discRadius: 4.2,
    disc: [0.85, 0.17, 0.08],
    moon: true,
    stars: 1,
    clouds: {
      cover: 0.28,
      softness: 0.5,
      scale: 0.9,
      lit: [0.07, 0.012, 0.01],
      shade: [0.006, 0.002, 0.003],
      stretch: 2.6,
    },
    exposure: 1.0,
    water: { deep: [0.002, 0.0, 0.001], shallow: [0.012, 0.002, 0.003] },
  },
};

/** A little dome: gradient sky, the light source low on one side, a hint of haze at the rim. */
function domeSwatch(s: SkySpec): string {
  const layers: string[] = [];
  if (s.stars > 0.5) {
    for (const [x, y] of [
      [22, 22],
      [64, 14],
      [80, 34],
      [40, 40],
      [12, 50],
    ]) {
      layers.push(`radial-gradient(circle at ${x}% ${y}%, rgba(255,240,235,0.9) 0, rgba(255,240,235,0) 2.2%)`);
    }
  }
  const disc = cssColor(s.moon ? s.disc : mixRgb([1, 1, 1], s.lightLow, 0.25));
  const glow = cssColor(s.glow.map((g) => Math.min(1, g * 0.9)) as RGB);
  if (s.discRadius > 0) {
    const size = s.moon ? 13 : 7;
    layers.push(`radial-gradient(circle at 70% 62%, ${disc} 0, ${disc} ${size}%, ${glow}aa ${size + 3}%, ${glow}00 ${size + 26}%)`);
  } else {
    layers.push(`radial-gradient(ellipse at 50% 30%, ${cssColor(s.clouds.lit)}cc 0, ${cssColor(s.clouds.shade)}00 70%)`);
  }
  layers.push(
    `linear-gradient(to bottom, ${cssColor(s.zenith)} 0%, ${cssColor(mixRgb(s.zenith, s.horizon, 0.55))} 45%, ` +
      `${cssColor(s.horizon)} 78%, ${cssColor(s.hazeColor)} 100%)`,
  );
  return layers.join(', ');
}

export const SKY_PRESETS: Record<SkyPresetId, SkyPresetDef> = Object.fromEntries(
  Object.entries(SPECS).map(([id, spec]) => [id, { ...spec, swatch: domeSwatch(spec) }]),
) as Record<SkyPresetId, SkyPresetDef>;
