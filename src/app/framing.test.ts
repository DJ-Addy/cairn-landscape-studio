import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCENE } from '../scene/defaults';
import { normalizeScene } from '../scene/validate';
import { SKY_PRESET_IDS } from '../scene/types';
import { SKY_PRESETS } from '../sky/presets';
import { suggestedSun } from './skySun';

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
