import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ATMOSPHERE, DEFAULT_SCENE } from '../scene/defaults';
import { encodeScene } from '../scene/serialize';
import { __resetStoreForTests, endCoalesce, getHistory, getScene, undo, updateScene } from '../scene/store';
import { normalizeScene } from '../scene/validate';
import { SKY_PRESET_IDS } from '../scene/types';
import { SKY_PRESETS } from '../sky/presets';
import { TERRAIN_PRESETS } from '../terrain/presets';
import { withTerrainPreset } from './presetViews';
import { fogHeightFor, suggestedSun, withAtmosphere, withSkyPreset } from './skySun';

describe('suggestedSun', () => {
  it('sinks a framed light as the camera tilts down, never below the horizon', () => {
    const moon = SKY_PRESETS.bloodMoon.suggested.sun;
    const steep = suggestedSun('bloodMoon', { yaw: DEFAULT_SCENE.camera.yaw, pitch: 60 });
    expect(steep.elevation).toBe(3);
    expect(suggestedSun('bloodMoon', { yaw: DEFAULT_SCENE.camera.yaw, pitch: 11 }).elevation).toBe(moon.elevation - 3);
  });

  it('gives the preset suggestion unchanged from the default view', () => {
    for (const id of SKY_PRESET_IDS) {
      expect(suggestedSun(id, DEFAULT_SCENE.camera)).toEqual(SKY_PRESETS[id].suggested.sun);
    }
  });

  it('keeps the light at the same angle from the view, on the link grid', () => {
    fc.assert(
      fc.property(fc.constantFrom(...SKY_PRESET_IDS), fc.integer({ min: 0, max: 3599 }), fc.integer({ min: 30, max: 850 }), (id, tenths, pitchTenths) => {
        const yaw = tenths / 10;
        const pitch = pitchTenths / 10;
        const sun = suggestedSun(id, { yaw, pitch });
        expect(sun.azimuth).toBeGreaterThanOrEqual(0);
        expect(sun.azimuth).toBeLessThan(360);
        if (!SKY_PRESETS[id].framed) expect(sun.elevation).toBe(SKY_PRESETS[id].suggested.sun.elevation);
        else if (pitch >= DEFAULT_SCENE.camera.pitch) expect(sun.elevation).toBeLessThanOrEqual(SKY_PRESETS[id].suggested.sun.elevation);
        const offset = (sun.azimuth - yaw - (SKY_PRESETS[id].suggested.sun.azimuth - DEFAULT_SCENE.camera.yaw) + 7200) % 360;
        expect(Math.min(offset, 360 - offset)).toBeLessThan(0.051);
        const scene = { ...DEFAULT_SCENE, sky: { ...DEFAULT_SCENE.sky, sun } };
        expect(normalizeScene(scene).sky.sun).toEqual(sun);
      }),
      { numRuns: 300 },
    );
  });
});

describe('PRESET_VIEWS', () => {
  it('frames every preset with a camera that normalizeScene keeps as is', async () => {
    const { PRESET_VIEWS } = await import('./presetViews');
    const { TERRAIN_PRESET_IDS } = await import('../scene/types');
    for (const id of TERRAIN_PRESET_IDS) {
      const scene = { ...DEFAULT_SCENE, camera: { ...DEFAULT_SCENE.camera, ...PRESET_VIEWS[id] } };
      expect(normalizeScene(scene).camera).toEqual(scene.camera);
    }
    expect(PRESET_VIEWS.peaks).toEqual({ pitch: DEFAULT_SCENE.camera.pitch, distance: DEFAULT_SCENE.camera.distance });
  });
});

describe('withSkyPreset and withAtmosphere (atmosphere spec R4.1, R1.3, R2.3)', () => {
  it('a preset pick applies its suggested sun, haze, clouds and fog in one undo step', () => {
    __resetStoreForTests();
    const camera = { ...DEFAULT_SCENE.camera, yaw: 200, pitch: 15 };
    updateScene((s) => ({ ...s, camera }), { history: 'skip' });
    const before = getScene();
    expect(getHistory().canUndo).toBe(false);
    updateScene((s) => withSkyPreset(s, 'storm'));
    const sky = getScene().sky;
    expect(sky).toEqual({
      preset: 'storm',
      sun: suggestedSun('storm', camera),
      haze: SKY_PRESETS.storm.suggested.haze,
      atmosphere: SKY_PRESETS.storm.suggested.atmosphere,
    });
    expect(sky.atmosphere).toEqual({ clouds: { coverage: 0.9, altitude: 0.3 }, fog: { density: 0.4, height: 0.35 } });
    // A copy, never the preset table's own object.
    expect(sky.atmosphere).not.toBe(SKY_PRESETS.storm.suggested.atmosphere);
    undo();
    expect(getScene().sky).toEqual(before.sky);
    expect(getHistory().canUndo).toBe(false);
  });

  it('every preset gives a scene that is already normalized; Clear restores the default atmosphere and link', () => {
    for (const id of SKY_PRESET_IDS) {
      const s = withSkyPreset({ ...DEFAULT_SCENE, sky: { ...DEFAULT_SCENE.sky, atmosphere: { clouds: { coverage: 1, altitude: 0 }, fog: { density: 1, height: 1 } } } }, id);
      expect(normalizeScene(s), id).toEqual(s);
      expect(s.sky.atmosphere, id).toEqual(SKY_PRESETS[id].suggested.atmosphere);
    }
    const clear = withSkyPreset(withSkyPreset(DEFAULT_SCENE, 'storm'), 'clear');
    expect(clear.sky.atmosphere).toEqual(DEFAULT_ATMOSPHERE);
    expect(clear).toEqual(DEFAULT_SCENE);
    expect(encodeScene(clear)).toBe(encodeScene(DEFAULT_SCENE));
  });

  it('withAtmosphere changes only the patched field, on the link grid, and keeps the scene normalized', () => {
    const sky = withAtmosphere(DEFAULT_SCENE.sky, { fog: { density: 0.43 } });
    expect(sky.atmosphere).toEqual({ ...DEFAULT_ATMOSPHERE, fog: { ...DEFAULT_ATMOSPHERE.fog, density: 0.43 } });
    expect(sky.preset).toBe(DEFAULT_SCENE.sky.preset);
    fc.assert(
      fc.property(
        fc.constantFrom('clouds.coverage', 'clouds.altitude', 'fog.density', 'fog.height'),
        fc.double({ min: -0.5, max: 1.5, noNaN: true }),
        (field, v) => {
          const [group, key] = field.split('.') as ['clouds' | 'fog', string];
          const next = withAtmosphere(DEFAULT_SCENE.sky, { [group]: { [key]: v } });
          const scene = { ...DEFAULT_SCENE, sky: next };
          expect(normalizeScene(scene)).toEqual(scene);
          const got = (next.atmosphere[group] as Record<string, number>)[key];
          expect(got).toBeCloseTo(Math.min(1, Math.max(0, v)), 3);
          const other = group === 'clouds' ? 'fog' : 'clouds';
          expect(next.atmosphere[other]).toEqual(DEFAULT_ATMOSPHERE[other]);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('on low land a preset fog keeps its share of the land: Storm over Dunes is mist in the troughs, not a white-out', () => {
    const dunes = { ...DEFAULT_SCENE, terrain: { ...DEFAULT_SCENE.terrain, preset: 'dunes' as const } };
    const relief = TERRAIN_PRESETS.dunes.relief;
    for (const id of SKY_PRESET_IDS) {
      const s = withSkyPreset(dunes, id);
      const fog = SKY_PRESETS[id].suggested.atmosphere.fog;
      expect(normalizeScene(s), id).toEqual(s);
      expect(s.sky.atmosphere.clouds, id).toEqual(SKY_PRESETS[id].suggested.atmosphere.clouds);
      expect(s.sky.atmosphere.fog.density, id).toBe(fog.density);
      // Fogged presets sink below the dune crests; fog-free ones keep the default height.
      if (fog.density > 0) {
        expect(s.sky.atmosphere.fog.height, id).toBeCloseTo(fog.height * relief, 3);
        expect(s.sky.atmosphere.fog.height, id).toBeLessThan(relief);
      } else expect(s.sky.atmosphere.fog.height, id).toBe(fog.height);
    }
    expect(withSkyPreset(dunes, 'storm').sky.atmosphere.fog).toEqual({ density: 0.4, height: 0.063 });
    // Clear still restores the neutral default, so the Dunes link stays short.
    expect(withSkyPreset(withSkyPreset(dunes, 'storm'), 'clear').sky.atmosphere).toEqual(DEFAULT_ATMOSPHERE);
  });

  it('picking a terrain preset moves fog that is on with the land, and leaves fog that is off alone', () => {
    const relief = TERRAIN_PRESETS.dunes.relief;
    const stormPeaks = withSkyPreset(DEFAULT_SCENE, 'storm');
    const toDunes = withTerrainPreset(stormPeaks, 'dunes');
    expect(toDunes.sky.atmosphere.fog).toEqual({ density: 0.4, height: 0.063 });
    expect(normalizeScene(toDunes).sky).toEqual(toDunes.sky);
    expect(withTerrainPreset(toDunes, 'peaks').sky.atmosphere.fog).toEqual({ density: 0.4, height: 0.35 });
    // Between presets of the same relief, and with no fog, the sky is the very same object.
    expect(withTerrainPreset(stormPeaks, 'mesa').sky).toBe(stormPeaks.sky);
    expect(withTerrainPreset(DEFAULT_SCENE, 'dunes').sky).toBe(DEFAULT_SCENE.sky);
    expect(withTerrainPreset(withTerrainPreset(DEFAULT_SCENE, 'dunes'), 'peaks').sky).toBe(DEFAULT_SCENE.sky);
    // Any fog height there and back lands within a link-grid step or so of where it started.
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1000 }), (k) => {
        const h = k / 1000;
        const there = fogHeightFor(h, 1, relief);
        expect(there).toBeLessThanOrEqual(relief);
        expect(Math.abs(fogHeightFor(there, relief, 1) - h)).toBeLessThan(0.0035);
      }),
      { numRuns: 300 },
    );
  });

  it('a slider drag on one field is one undo step, and the next drag is another', () => {
    __resetStoreForTests();
    for (const v of [0.1, 0.2, 0.3]) {
      updateScene((s) => ({ ...s, sky: withAtmosphere(s.sky, { fog: { density: v } }) }), { coalesceKey: 'atmosphere:fog.density' });
    }
    endCoalesce();
    updateScene((s) => ({ ...s, sky: withAtmosphere(s.sky, { fog: { density: 0.5 } }) }), { coalesceKey: 'atmosphere:fog.density' });
    endCoalesce();
    undo();
    expect(getScene().sky.atmosphere.fog.density).toBe(0.3);
    undo();
    expect(getScene().sky.atmosphere).toEqual(DEFAULT_ATMOSPHERE);
    expect(getHistory().canUndo).toBe(false);
  });
});
