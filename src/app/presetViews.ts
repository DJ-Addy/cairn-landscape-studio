import type { CameraState, TerrainPresetId } from '../scene/types';

/**
 * The camera tilt and distance each terrain preset is framed with when it is picked (the yaw
 * is kept). Spires read best from low over the water with the horizon behind them; tablelands
 * and gorges need a higher view, or they show only as a wall of cliffs.
 */
export const PRESET_VIEWS: Record<TerrainPresetId, Pick<CameraState, 'pitch' | 'distance'>> = {
  peaks: { pitch: 7, distance: 2.2 },
  mesa: { pitch: 12, distance: 2.7 },
  dunes: { pitch: 12, distance: 2.6 },
  archipelago: { pitch: 12, distance: 2.6 },
  canyon: { pitch: 16, distance: 2.8 },
};
