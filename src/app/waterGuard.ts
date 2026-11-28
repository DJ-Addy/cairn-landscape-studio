/**
 * Keeps the camera's eye above the water. Raising the water (or tilting and zooming the
 * camera down towards it) must never leave the default view looking out from under the
 * surface, so every water or camera change from the interface passes its scene through
 * keepEyeAboveWater as part of the same update: the camera tilts up just enough, and only
 * if the tilt alone cannot do it does it also back away.
 */
import {
  CAMERA_DISTANCE_MAX,
  CAMERA_PITCH_MAX,
  CAMERA_TARGET_Y,
  HEIGHT_SCALE,
} from '../scene/constants';
import { DEG } from '../scene/math';
import type { CameraState, Scene, WaterState } from '../scene/types';

/** World units the eye keeps above the water surface (about an eighth of the tallest peak). */
export const EYE_WATER_MARGIN = 0.05;

/** World height of the camera's eye (see cameraBasis). */
export function eyeHeight(camera: Pick<CameraState, 'pitch' | 'distance'>): number {
  return CAMERA_TARGET_Y + camera.distance * Math.sin(camera.pitch * DEG);
}

/** The lowest the eye may be for this water: the surface plus the margin (none without water). */
export function minEyeHeight(water: WaterState): number {
  return water.enabled ? water.level * HEIGHT_SCALE + EYE_WATER_MARGIN : -Infinity;
}

export function eyeAboveWater(scene: Pick<Scene, 'camera' | 'water'>): boolean {
  return eyeHeight(scene.camera) >= minEyeHeight(scene.water) - 1e-9;
}

/**
 * The scene unchanged when the eye is already high enough, else the same scene with the
 * camera tilted up (and, if need be, pulled back) to sit just above the water. Pitch and
 * distance stay on the share-link grid (0.1 degree, 0.001), rounded up so the eye clears.
 */
export function keepEyeAboveWater<S extends Pick<Scene, 'camera' | 'water'>>(scene: S): S {
  if (eyeAboveWater(scene)) return scene;
  const rise = minEyeHeight(scene.water) - CAMERA_TARGET_Y;
  const { camera } = scene;
  let pitch = camera.pitch;
  let distance = camera.distance;
  const sinNeeded = rise / distance;
  if (sinNeeded < Math.sin(CAMERA_PITCH_MAX * DEG)) {
    pitch = Math.min(CAMERA_PITCH_MAX, Math.ceil((Math.asin(sinNeeded) / DEG) * 10 - 1e-6) / 10);
  } else {
    pitch = CAMERA_PITCH_MAX;
    distance = Math.min(CAMERA_DISTANCE_MAX, Math.ceil((rise / Math.sin(CAMERA_PITCH_MAX * DEG)) * 1000 - 1e-6) / 1000);
  }
  // Rounding up by a hair's width can still fall short by float error: nudge once more.
  if (eyeHeight({ pitch, distance }) < minEyeHeight(scene.water) - 1e-9 && pitch < CAMERA_PITCH_MAX) {
    pitch = Math.min(CAMERA_PITCH_MAX, Math.round(pitch * 10 + 1) / 10);
  }
  if (pitch === camera.pitch && distance === camera.distance) return scene;
  return { ...scene, camera: { ...camera, pitch, distance } };
}
