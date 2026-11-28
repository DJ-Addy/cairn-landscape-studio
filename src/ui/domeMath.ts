/**
 * Geometry of the sky dome control: the sky seen from straight above, drawn heading-up
 * so the top of the dome is the direction the camera looks and the bottom is behind it.
 * The rim is the horizon (elevation 0) and the centre is the zenith (elevation 90).
 *
 * Screen angle theta is measured clockwise from "up" in degrees. The camera sits at
 * azimuth `yaw` from the target and looks towards azimuth yaw + 180, so
 *   theta = yaw + 180 - azimuth.
 */
import { SUN_ELEVATION_MAX, SUN_ELEVATION_MIN } from '../scene/constants';
import type { SunState } from '../scene/types';

const RAD = Math.PI / 180;

export const wrap360 = (deg: number): number => {
  const w = deg % 360;
  return w < 0 ? w + 360 : w === 0 ? 0 : w;
};

/** Unit-radius offset (x right, y down) of a world azimuth on the dome rim. */
export function azimuthToOffset(azimuth: number, cameraYaw: number): { x: number; y: number } {
  const theta = (cameraYaw + 180 - azimuth) * RAD;
  return { x: Math.sin(theta), y: -Math.cos(theta) };
}

/** Distance from the centre as a fraction of the rim radius (rim = 1, slightly beyond for sun below horizon). */
export function elevationToRadius(elevation: number): number {
  return 1 - elevation / 90;
}

/** Sun position in dome units (rim radius 1), x right, y down. */
export function sunToDome(sun: SunState, cameraYaw: number): { x: number; y: number } {
  const r = elevationToRadius(sun.elevation);
  const o = azimuthToOffset(sun.azimuth, cameraYaw);
  return { x: o.x * r, y: o.y * r };
}

/** Inverse of sunToDome: a point in dome units back to a sun, clamped and rounded to 0.1 degree. */
export function domeToSun(x: number, y: number, cameraYaw: number): SunState {
  const r = Math.hypot(x, y);
  const theta = r > 1e-9 ? Math.atan2(x, -y) / RAD : 0;
  const azimuth = wrap360(Math.round(wrap360(cameraYaw + 180 - theta) * 10) / 10);
  const rawEl = 90 * (1 - r);
  const elevation = Math.round(Math.min(SUN_ELEVATION_MAX, Math.max(SUN_ELEVATION_MIN, rawEl)) * 10) / 10;
  return { azimuth: azimuth >= 360 ? 0 : azimuth, elevation };
}
