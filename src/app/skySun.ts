import { SUN_ELEVATION_MAX } from '../scene/constants';
import { DEFAULT_SCENE } from '../scene/defaults';
import type { CameraState, SkyPresetId, SunState } from '../scene/types';
import { SKY_PRESETS } from '../sky/presets';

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
