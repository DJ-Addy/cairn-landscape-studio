/**
 * View-model types for the presentational interface. The UI never imports the renderer,
 * terrain or store modules: the app layer (src/app) maps those into these plain shapes,
 * and the dev gallery (ui-lab.html) feeds them mock data.
 */
import type { AtmosphereState, MaterialId, SkyPresetId, SunState, TerrainPresetId } from '../scene/types';

export type Tool = 'orbit' | 'raise' | 'lower' | 'smooth';
export const TOOLS: readonly Tool[] = ['orbit', 'raise', 'lower', 'smooth'];

export interface TerrainPresetOption {
  id: TerrainPresetId;
  label: string;
  description: string;
  /** Data URL of a shaded-relief thumbnail at the current seed, once computed. */
  thumbnail?: string;
  /** Replaces the hint's "Starts afresh at this seed." when the preset also changes the look. */
  note?: string;
}

export interface SkyPresetOption {
  id: SkyPresetId;
  label: string;
  /** CSS background that paints a small sky dome. */
  swatch: string;
}

export interface MaterialOption {
  id: MaterialId;
  label: string;
  /** CSS background that reads as a shaded sphere. */
  swatch: string;
}

export interface TerrainModel {
  seed: number;
  preset: TerrainPresetId;
  presets: readonly TerrainPresetOption[];
  strokeCount: number;
}

export interface SculptModel {
  tool: Tool;
  radius: number;
  strength: number;
}

export interface SkyModel {
  preset: SkyPresetId;
  presets: readonly SkyPresetOption[];
  sun: SunState;
  haze: number;
  /** Camera yaw in degrees; the dome is drawn heading-up, as seen from the camera. */
  cameraYaw: number;
  /** Clouds and ground fog (the Air page). */
  atmosphere: AtmosphereState;
}

/** A change to some atmosphere values; each Air slider sends its own field. */
export interface AtmospherePatch {
  clouds?: Partial<AtmosphereState['clouds']>;
  fog?: Partial<AtmosphereState['fog']>;
}

export interface MaterialModel {
  id: MaterialId;
  options: readonly MaterialOption[];
}

export interface WaterModel {
  enabled: boolean;
  level: number;
}

export type PreviewScale = 0.5 | 0.75 | 1;
export const PREVIEW_SCALES: readonly PreviewScale[] = [0.5, 0.75, 1];

export interface ViewModel {
  yaw: number;
  pitch: number;
  distance: number;
  previewScale: PreviewScale;
}

export type RenderStage = 'coarse' | 'medium' | 'full' | 'refine' | 'done' | 'cancelled';

export type RenderStatus =
  | { phase: 'idle' }
  | {
      phase: 'rendering';
      stage: RenderStage;
      progress: number;
      samples: number;
      targetSamples: number;
      elapsedMs: number;
    }
  | {
      phase: 'result';
      width: number;
      height: number;
      samples: number;
      elapsedMs: number;
    };

export interface HistoryModel {
  canUndo: boolean;
  canRedo: boolean;
}

/**
 * Where the final render's frame sits in the viewport, in CSS pixels from the viewport's top
 * left. The live preview is drawn so that this rectangle shows exactly what Render produces.
 */
export interface FrameRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ToastModel {
  id: number;
  text: string;
  tone?: 'ok' | 'info';
}

export interface StudioModel {
  terrain: TerrainModel;
  sculpt: SculptModel;
  sky: SkyModel;
  material: MaterialModel;
  water: WaterModel;
  view: ViewModel;
  history: HistoryModel;
  render: RenderStatus;
  toast: ToastModel | null;
  /** When the clipboard is blocked, the link is shown in a selectable field instead. */
  linkFallback: string | null;
  /** Milliseconds per preview frame, shown in the status strip. */
  previewMs: number | null;
  /** The final render's frame in the viewport, for the frame guides (none before layout). */
  frame?: FrameRect | null;
}

export interface StudioActions {
  onTerrainPreset(id: TerrainPresetId): void;
  onRandomize(): void;
  onTool(tool: Tool): void;
  onBrushRadius(radius: number): void;
  onBrushStrength(strength: number): void;
  onSun(sun: SunState): void;
  /** The sun drag ended; lets the app close its coalesced history entry. */
  onSunCommit?(): void;
  /** A slider gesture on a scene value (haze, clouds, fog, water level) ended; closes its undo step. */
  onSliderCommit?(): void;
  onSkyPreset(id: SkyPresetId): void;
  onHaze(haze: number): void;
  /** An Air slider moved: clouds or fog. A whole drag is one undo step (onSliderCommit ends it). */
  onAtmosphere(patch: AtmospherePatch): void;
  onMaterial(id: MaterialId): void;
  onWaterToggle(enabled: boolean): void;
  onWaterLevel(level: number): void;
  /** Orbit the camera by a delta in degrees (trackball). */
  onOrbit(dYaw: number, dPitch: number): void;
  onResetView(): void;
  onPreviewScale(scale: PreviewScale): void;
  onRender(): void;
  onCancelRender(): void;
  onDownload(): void;
  onCopyLink(): void;
  onBackToEdit(): void;
  onUndo(): void;
  onRedo(): void;
  onDismissLinkFallback(): void;
}
