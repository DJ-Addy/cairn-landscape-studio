/**
 * Sky changes the app makes in one step: a preset's suggested sun for the current view, the
 * whole preset (sun, haze, clouds and fog together), one atmosphere slider at a time, and the
 * fog keeping its share of the land when the terrain preset changes.
 */
import { SUN_ELEVATION_MAX } from '../scene/constants';
import { DEFAULT_SCENE } from '../scene/defaults';
import type { AtmosphereState, CameraState, Scene, SkyPresetId, SkyState, SunState, TerrainPresetId } from '../scene/types';
import { normalizeScene } from '../scene/validate';
import { SKY_PRESETS } from '../sky/presets';
import { TERRAIN_PRESETS } from '../terrain/presets';
import type { AtmospherePatch } from '../ui/types';

/** Lowest elevation a framed light is moved to: on the horizon, half risen. */
const FRAMED_MIN_ELEVATION = 3;

/**
 * A sky preset's suggested sun for the current view. Presets are composed for the default
 * camera (dusk light raking from the left, the blood moon hanging beside the peaks), so the
 * azimuth keeps the same offset from the camera yaw after the user has orbited. A framed light
 * also sinks as the camera tilts down, so it stays inside the frame.
 */
export function suggestedSun(id: SkyPresetId, camera: Pick<CameraState, 'yaw' | 'pitch'>): SunState {
  const preset = SKY_PRESETS[id];
  const { azimuth, elevation } = preset.suggested.sun;
  const wrapped = (((azimuth + camera.yaw - DEFAULT_SCENE.camera.yaw) % 360) + 360) % 360;
  // Same 0.1 degree grid as normalizeScene, so a copied link reopens exactly this sun.
  const turned = Math.round(wrapped * 10) / 10;
  let el = elevation;
  if (preset.framed) {
    const tilted = elevation - 0.75 * (camera.pitch - DEFAULT_SCENE.camera.pitch);
    el = Math.round(Math.min(SUN_ELEVATION_MAX, Math.max(FRAMED_MIN_ELEVATION, tilted)) * 10) / 10;
  }
  return { azimuth: turned >= 360 ? 0 : turned, elevation: el };
}

/**
 * The sky with one or more atmosphere values changed. Values are clamped and snapped exactly as
 * a share link would be (normalizeScene), so the store holds the scene a copied link reopens.
 * The block is always present in memory (decisions.md item 2); only the link leaves it out at
 * its default.
 */
export function withAtmosphere(sky: SkyState, patch: AtmospherePatch): SkyState {
  const next: AtmosphereState = {
    clouds: { ...sky.atmosphere.clouds, ...patch.clouds },
    fog: { ...sky.atmosphere.fog, ...patch.fog },
  };
  return { ...sky, atmosphere: normalizeScene({ sky: { atmosphere: next } }).sky.atmosphere };
}

/** The highest point of a terrain preset before sculpting, in heightmap units (Dunes: 0.18). */
const reliefOf = (id: TerrainPresetId): number => TERRAIN_PRESETS[id]?.relief ?? 1;

/**
 * A fog top moved from land of one relief to land of another, so the fog keeps its share of the
 * land. Fog height, like the water level, is measured against the tallest a peak can be, and a
 * sky preset composes its fog for full-height land: on the low sand sea of Dunes (relief 0.18)
 * Storm's 0.35 would bury every dune, while 0.35 x 0.18 = 0.063 leaves mist in the troughs.
 * Snapped to the link grid; unchanged when the reliefs match.
 */
export function fogHeightFor(height: number, fromRelief: number, toRelief: number): number {
  if (fromRelief === toRelief || !(fromRelief > 0)) return height;
  const h = Math.round(Math.min(1, Math.max(0, (height * toRelief) / fromRelief)) * 1000) / 1000;
  return h === 0 ? 0 : h;
}

/**
 * Picks a sky preset: its colours, its suggested sun turned with the current view, its haze and
 * its clouds and fog, all in one scene (so one undo step). A preset's fog is composed for
 * full-height land and is lowered to the current terrain's relief (fogHeightFor); a preset with
 * no fog keeps its default height, so Clear restores the neutral default on every terrain.
 */
export function withSkyPreset(scene: Scene, id: SkyPresetId): Scene {
  const { haze, atmosphere } = SKY_PRESETS[id].suggested;
  const { density, height } = atmosphere.fog;
  return {
    ...scene,
    sky: {
      preset: id,
      sun: suggestedSun(id, scene.camera),
      haze,
      // A copy: scenes are immutable values and must not share objects with the preset table.
      atmosphere: {
        clouds: { ...atmosphere.clouds },
        fog: { density, height: density > 0 ? fogHeightFor(height, 1, reliefOf(scene.terrain.preset)) : height },
      },
    },
  };
}

/**
 * The sky after the terrain changes from one preset to another: fog that is on keeps its share
 * of the land (Storm's valley fog over Peaks becomes low mist over Dunes, and back again). Fog
 * that is off is left alone, so a default atmosphere stays default and out of the link.
 */
export function withFogForTerrain(sky: SkyState, from: TerrainPresetId, to: TerrainPresetId): SkyState {
  const fog = sky.atmosphere.fog;
  const height = fog.density > 0 ? fogHeightFor(fog.height, reliefOf(from), reliefOf(to)) : fog.height;
  return height === fog.height ? sky : { ...sky, atmosphere: { ...sky.atmosphere, fog: { ...fog, height } } };
}
