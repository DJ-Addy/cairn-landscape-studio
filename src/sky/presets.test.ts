/** The sky preset table (sky spec, design "Testing Strategy": Preset table). */
import { describe, expect, it } from 'vitest';
import { DEFAULT_ATMOSPHERE, DEFAULT_SCENE } from '../scene/defaults';
import { SKY_PRESET_IDS } from '../scene/types';
import { normalizeScene } from '../scene/validate';
import { SKY_PRESETS } from './presets';

const isRgb = (c: unknown, max = Infinity) =>
  Array.isArray(c) && c.length === 3 && c.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max);

describe('sky preset table', () => {
  it('defines every SkyPresetId, under its own id', () => {
    expect(Object.keys(SKY_PRESETS).sort()).toEqual([...SKY_PRESET_IDS].sort());
    for (const id of SKY_PRESET_IDS) {
      expect(SKY_PRESETS[id].id).toBe(id);
      expect(SKY_PRESETS[id].label.length).toBeGreaterThan(0);
      expect(SKY_PRESETS[id].swatch.length).toBeGreaterThan(0);
    }
  });

  it('AtmPresetRange: suggests a sun, haze and atmosphere that are in range and already normalized', () => {
    for (const id of SKY_PRESET_IDS) {
      const { sun, haze, atmosphere } = SKY_PRESETS[id].suggested;
      const values = [atmosphere.clouds.coverage, atmosphere.clouds.altitude, atmosphere.fog.density, atmosphere.fog.height];
      for (const v of values) expect(Number.isFinite(v) && v >= 0 && v <= 1, id).toBe(true);
      const sky = { preset: id, sun: { ...sun }, haze, atmosphere: structuredClone(atmosphere) };
      const normalized = normalizeScene({ ...DEFAULT_SCENE, sky }).sky;
      expect(normalized, id).toEqual(sky);
    }
  });

  it('suggests the atmosphere each preset is composed with (R4.2)', () => {
    const atm = (id: keyof typeof SKY_PRESETS) => SKY_PRESETS[id].suggested.atmosphere;
    expect(atm('clear')).toEqual(DEFAULT_ATMOSPHERE);
    expect(atm('dusk')).toEqual({ clouds: { coverage: 0.5, altitude: 0.4 }, fog: { density: 0.2, height: 0.25 } });
    expect(atm('storm')).toEqual({ clouds: { coverage: 0.9, altitude: 0.3 }, fog: { density: 0.4, height: 0.35 } });
    expect(atm('bloodMoon')).toEqual({ clouds: { coverage: 0.3, altitude: 0.6 }, fog: { density: 0, height: 0.3 } });
  });

  it('keeps the default scene and the Clear preset in step', () => {
    // Picking Clear from the default view gives back the opening shot's light.
    expect(DEFAULT_SCENE.sky.preset).toBe('clear');
    expect(SKY_PRESETS.clear.suggested.sun).toEqual(DEFAULT_SCENE.sky.sun);
    expect(SKY_PRESETS.clear.suggested.haze).toBe(DEFAULT_SCENE.sky.haze);
    expect(SKY_PRESETS.clear.suggested.atmosphere).toEqual(DEFAULT_SCENE.sky.atmosphere);
    expect(SKY_PRESETS.clear.suggested.atmosphere.clouds.coverage).toBe(0.5);
  });

  it('has finite, non-negative colours and sane numbers', () => {
    for (const id of SKY_PRESET_IDS) {
      const p = SKY_PRESETS[id];
      for (const key of ['zenith', 'horizon', 'hazeColor', 'ambient', 'bounce'] as const) expect(isRgb(p[key], 1), `${id}.${key}`).toBe(true);
      for (const key of ['lightHigh', 'lightLow', 'glow', 'disc'] as const) expect(isRgb(p[key]), `${id}.${key}`).toBe(true);
      expect(isRgb(p.clouds.lit) && isRgb(p.clouds.shade) && isRgb(p.water.deep, 1) && isRgb(p.water.shallow, 1), id).toBe(true);
      for (const v of [p.falloff, p.hazeHeight, p.lowGlow, p.discRadius, p.stars, p.exposure, ...p.hazeDensity]) {
        expect(Number.isFinite(v) && v >= 0, id).toBe(true);
      }
      expect(p.hazeDensity[0]).toBeLessThanOrEqual(p.hazeDensity[1]);
      expect(p.clouds.cover).toBeGreaterThanOrEqual(0);
      expect(p.clouds.cover).toBeLessThanOrEqual(1);
    }
  });
});
