/**
 * View-model types for the presentational interface. The UI never imports the renderer,
 * terrain or store modules: the app layer (src/app) maps those into these plain shapes,
 * and the dev gallery (ui-lab.html) feeds them mock data.
 */
import type {
  AtmosphereState,
  MaterialId,
  ObjectKind,
  ObjectMaterialId,
  SceneObject,
  SkyPresetId,
  SunState,
  TerrainPresetId,
  TerrainShapeState,
} from '../scene/types';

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
  /** Roughness, erosion and terraces (the Sculpt slab's Shape page, terrain-shaping spec). */
  shape: TerrainShapeState;
}

/** A change to some Shape values; each Shape slider sends its own field. */
export type ShapePatch = Partial<TerrainShapeState>;

export interface SculptModel {
  tool: Tool;
  radius: number;
  strength: number;
  /**
   * Counts the tool keys (1 to 4) pressed: each one shows the Sculpt slab's Brush page, even
   * when it picks the tool already lit (terrain-shaping R4.4).
   */
  toolKey?: number;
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

export type RenderStage = 'preparing' | 'coarse' | 'medium' | 'full' | 'refine' | 'done' | 'cancelled';

export type RenderStatus =
  | { phase: 'idle' }
  | {
      phase: 'rendering';
      stage: RenderStage;
      progress: number;
      samples: number;
      targetSamples: number;
      elapsedMs: number;
      /** The frozen scene has objects (the 'preparing' stage then waits for their program). */
      objects?: boolean;
    }
  | {
      phase: 'result';
      width: number;
      height: number;
      samples: number;
      elapsedMs: number;
    };

/** The left rack's two pages: Land (the Terrain and Sculpt slabs) and Objects (objects spec R6.1). */
export type LeftPage = 'land' | 'objects';

export interface ObjectKindOption {
  id: ObjectKind;
  label: string;
  /** Turning it changes how it looks; a sphere, cylinder or cone gets no Turn slider (unless Checker). */
  turns: boolean;
}

export interface ObjectMaterialOption {
  id: ObjectMaterialId;
  label: string;
  /** CSS background that reads as a lit sphere of this finish. */
  swatch: string;
}

export interface ObjectsModel {
  /** The placed objects, in draw order; a chip's index is the object's index. */
  objects: readonly SceneObject[];
  /** The index of the selected object, or null. */
  selected: number | null;
  kinds: readonly ObjectKindOption[];
  materials: readonly ObjectMaterialOption[];
  /** OBJECT_COUNT_MAX: the add sockets and Duplicate turn off at this many. */
  max: number;
}

/** One tile of the sample gallery's strip (sample-gallery spec). */
export interface GallerySample {
  /** A SampleId (src/scene/samples.ts), as a plain string so src/ui does not import sample data. */
  id: string;
  name: string;
  /** One line; the tile's accessible description. */
  description: string;
  /** Hint-strip text while the pointer or focus is on the tile. */
  hint: string;
  /** CSS background shown until the thumbnail is ready: the sample's sky swatch. */
  placeholder: string;
  /** JPEG data URL of the sample's still, once rendered. */
  thumbnail?: string;
  /**
   * The thumbnail is a still of the sample without its objects, shown until the objects program
   * has compiled (a first visit on a cold shader cache); the full still then replaces it.
   */
  thumbnailPartial?: boolean;
}

export interface GalleryModel {
  samples: readonly GallerySample[];
  /** The strip is shown (desktop studio and stacked editor; the phone viewer never shows it). */
  open: boolean;
  /** Id of the sample the open scene equals apart from the camera, or null. */
  openedId: string | null;
}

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
  /** Which page the left rack shows. */
  leftPage: LeftPage;
  objects: ObjectsModel;
  /**
   * The scene has objects the live preview cannot draw yet: their shader program is still
   * compiling (the first visit, a few seconds). The viewport says so instead of looking broken.
   */
  objectsPreparing?: boolean;
  /** The sample gallery's strip and the Samples button. */
  gallery: GalleryModel;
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
  /** A slider gesture on a scene value (haze, clouds, fog, water level, shape) ended; closes its undo step. */
  onSliderCommit?(): void;
  /** A Shape slider moved: roughness, erosion, terraces or Flatten. A whole drag is one undo step (onSliderCommit ends it). */
  onShape(patch: ShapePatch): void;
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
  /** Switch the left rack between Land and Objects (leaving Objects clears the selection). */
  onLeftPage(page: LeftPage): void;
  /** Add an object of this kind where the frame's centre meets the land, and select it. */
  onAddObject(kind: ObjectKind): void;
  onSelectObject(index: number | null): void;
  onDuplicateObject(): void;
  onDeleteObject(): void;
  /** The selected object's finish: one undo step. */
  onObjectMaterial(id: ObjectMaterialId): void;
  /** Size, Lift and Turn of the selected object: a whole drag is one undo step (onSliderCommit ends it). */
  onObjectSize(size: number): void;
  onObjectLift(lift: number): void;
  onObjectTurn(yaw: number): void;
  /** Open a sample: the whole scene, one undo step. */
  onOpenSample(id: string): void;
  /** The Samples button: shows the strip, or hides it without a toast. */
  onToggleGallery(): void;
  /** The strip's close control: hides it with the "Samples stay in the top bar." toast. */
  onDismissGallery(): void;
}
