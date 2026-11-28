/**
 * Geometry of the sky dome control: the sky seen from straight above, drawn heading-up
 * so the top of the dome is the direction the camera looks and the bottom is behind it.
 * The rim is the horizon (elevation 0) and the centre is the zenith (elevation 90).
 *
 * Screen angle theta is measured clockwise from "up" in degrees. The camera sits at
 * azimuth `yaw` from the target and looks towards azimuth yaw + 180, so
 *   theta = yaw + 180 - azimuth.
 *
 * The scene's azimuth grows anticlockwise seen from above (0 is world +z, 90 is world +x,
 * see sunDirection). A compass seen from above runs clockwise, so the dome labels and the
 * readout use the compass bearing, bearing = -azimuth (mod 360): north is azimuth 0, east is
 * azimuth 270, south 180 and west 90. Only the labels follow this; the geometry and the
 * lighting are the scene's own.
 */
import { SUN_ELEVATION_MAX, SUN_ELEVATION_MIN } from '../scene/constants';
import type { SunState } from '../scene/types';

const RAD = Math.PI / 180;

export const wrap360 = (deg: number): number => {
  const w = deg % 360;
  return w < 0 ? w + 360 : w === 0 ? 0 : w;
};

/** Compass bearing (clockwise from north, seen from above) of a scene azimuth. */
export function azimuthToBearing(azimuth: number): number {
  return wrap360(-azimuth);
}

/** Scene azimuth of a compass bearing (the inverse of azimuthToBearing). */
export function bearingToAzimuth(bearing: number): number {
  return wrap360(-bearing);
}

/** The four cardinal labels of the dome rim, clockwise from north. */
export const CARDINALS: readonly { label: 'N' | 'E' | 'S' | 'W'; bearing: number }[] = [
  { label: 'N', bearing: 0 },
  { label: 'E', bearing: 90 },
  { label: 'S', bearing: 180 },
  { label: 'W', bearing: 270 },
];

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
const POINT_NAMES: Record<(typeof POINTS)[number], string> = {
  N: 'north',
  NE: 'north-east',
  E: 'east',
  SE: 'south-east',
  S: 'south',
  SW: 'south-west',
  W: 'west',
  NW: 'north-west',
};

/** The nearest of the eight compass points to a bearing ('N', 'NE', ... 'NW'). */
export function compassPoint(bearing: number): (typeof POINTS)[number] {
  return POINTS[Math.round(wrap360(bearing) / 45) % 8];
}

/** The compass point spelled out, for screen readers ('south-west'). */
export function compassPointName(bearing: number): string {
  return POINT_NAMES[compassPoint(bearing)];
}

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
