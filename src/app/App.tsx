/**
 * The connected studio: reads the scene store and the engine, maps them into the
 * presentational Studio's model, and turns its actions into store updates and engine calls.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { MATERIALS } from '../materials/materials';
import { OBJECT_MATERIALS, OBJECT_SHAPES } from '../objects';
import { BRUSH_RADIUS_MAX, BRUSH_RADIUS_MIN, OBJECT_COUNT_MAX, WATER_LEVEL_MAX, WATER_LEVEL_MIN } from '../scene/constants';
import { DEFAULT_SCENE } from '../scene/defaults';
import { clamp } from '../scene/math';
import { matchingSample, sampleById } from '../scene/samples';
import { sceneToUrl } from '../scene/serialize';
import { endCoalesce, getScene, redo, undo, updateScene, useHistory, useScene } from '../scene/store';
import { MATERIAL_IDS, OBJECT_KINDS, OBJECT_MATERIAL_IDS, SKY_PRESET_IDS, TERRAIN_PRESET_IDS, type SceneObject } from '../scene/types';
import { SKY_PRESETS } from '../sky/presets';
import { randomSeed, TERRAIN_PRESETS } from '../terrain';
import { copyText } from '../export/clipboard';
import { Studio } from '../ui/Studio';
import type {
  AtmospherePatch,
  FrameRect,
  LeftPage,
  MaterialOption,
  ObjectKindOption,
  ObjectMaterialOption,
  ObjectsModel,
  PreviewScale,
  ShapePatch,
  SkyPresetOption,
  StudioActions,
  StudioModel,
  Tool,
} from '../ui/types';
import { NARROW_QUERY, useMediaQuery } from '../ui/useMediaQuery';
import type { Engine } from './engine';
import { gallerySamples, sampleOpenedToast, SAMPLES_DISMISSED_TOAST, stripShownAtStart, withSample } from './gallery';
import { loadGalleryDismissed, loadPrefs, saveGalleryDismissed, savePrefs } from './prefs';
import { useSampleThumbnails } from './sampleThumbnails';
import { withObjectChanged, withObjectDuplicated, withObjectRemoved } from './objectEdits';
import { escapeTarget, useShortcuts } from './shortcuts';
import { PRESET_DEFAULT_NOTE, PRESET_LOOKS, PRESET_VIEWS, withShape, withTerrainPreset, withTerrainSeed, withWaterSwitched } from './presetViews';
import { withAtmosphere, withSkyPreset } from './skySun';
import { usePresetThumbnails } from './thumbnails';
import { showToast, useToast } from './toasts';
import { keepEyeAboveWater } from './waterGuard';

const SKY_OPTIONS: SkyPresetOption[] = SKY_PRESET_IDS.map((id) => ({
  id,
  label: SKY_PRESETS[id].label,
  swatch: SKY_PRESETS[id].swatch,
}));

const MATERIAL_OPTIONS: MaterialOption[] = MATERIAL_IDS.map((id) => ({
  id,
  label: MATERIALS[id].label,
  swatch: MATERIALS[id].swatch,
}));

const OBJECT_KIND_OPTIONS: ObjectKindOption[] = OBJECT_KINDS.map((id) => ({
  id,
  label: OBJECT_SHAPES[id].label,
  turns: OBJECT_SHAPES[id].turns,
}));

const OBJECT_MATERIAL_OPTIONS: ObjectMaterialOption[] = OBJECT_MATERIAL_IDS.map((id) => ({
  id,
  label: OBJECT_MATERIALS[id].label,
  swatch: OBJECT_MATERIALS[id].swatch,
}));

/**
 * Undo and redo restore everything but the live camera, so a restored water level can sit
 * above the eye: lift the camera clear of it, outside the history like any camera move.
 */
function undoKeepingView(): void {
  undo();
  updateScene(keepEyeAboveWater, { history: 'skip' });
}

function redoKeepingView(): void {
  redo();
  updateScene(keepEyeAboveWater, { history: 'skip' });
}

/** One undo step per Air slider: a drag on Fog never merges with one on Clouds. */
function atmosphereKey(patch: AtmospherePatch): string {
  const fields = [
    ...Object.keys(patch.clouds ?? {}).map((k) => `clouds.${k}`),
    ...Object.keys(patch.fog ?? {}).map((k) => `fog.${k}`),
  ];
  return `atmosphere:${fields.join(',')}`;
}

/** One undo step per Shape slider: a drag on Terraces never merges with one on Roughness. */
function shapeCoalesceKey(patch: ShapePatch): string {
  return `shape:${Object.keys(patch).join(',')}`;
}

/** Moves the engine's canvas into whichever layout is mounted, without recreating it. */
function CanvasHost({ canvas }: { canvas: HTMLCanvasElement }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    host.appendChild(canvas);
    return () => {
      if (canvas.parentNode === host) host.removeChild(canvas);
    };
  }, [canvas]);
  return <div ref={ref} className="canvas-host" />;
}

/**
 * arrivedOnLink: the page was opened on a #scene= link, readable or not (read in main.tsx before
 * anything rewrites the address bar); the samples strip then starts hidden (sample-gallery R4.2).
 */
export function App({ engine, ready, arrivedOnLink = false }: { engine: Engine; ready: boolean; arrivedOnLink?: boolean }) {
  const scene = useScene();
  const history = useHistory();
  const status = useSyncExternalStore(engine.subscribeStatus, engine.getStatus, engine.getStatus);
  const narrow = useMediaQuery(NARROW_QUERY);

  const [prefs] = useState(loadPrefs);
  const [tool, setTool] = useState<Tool>('orbit');
  /** Tool keys pressed: each shows the Sculpt slab's Brush page, where the lit tool is. */
  const [toolKey, setToolKey] = useState(0);
  const [brushRadius, setBrushRadius] = useState(prefs.brushRadius);
  const [brushStrength, setBrushStrength] = useState(prefs.brushStrength);
  const [previewScale, setPreviewScale] = useState<PreviewScale>(prefs.previewScale);
  const toast = useToast();
  const frameFit = useSyncExternalStore(engine.subscribeFrame, engine.getFrameFit, engine.getFrameFit);
  const [linkFallback, setLinkFallback] = useState<string | null>(null);
  const [previewMs, setPreviewMs] = useState<number | null>(null);
  const [leftPage, setLeftPage] = useState<LeftPage>('land');
  // Shown from the first layout on a first visit that did not arrive on a link, so the canvas
  // has its final size before the first lit frame (sample-gallery R4.1).
  const [galleryOpen, setGalleryOpen] = useState(() => stripShownAtStart({ arrivedOnLink, dismissed: loadGalleryDismissed() }));
  const galleryOpenRef = useRef(galleryOpen);
  galleryOpenRef.current = galleryOpen;
  const selection = useSyncExternalStore(engine.subscribeSelection, engine.getSelection, engine.getSelection);
  const objectsPreparing = useSyncExternalStore(engine.subscribeObjectsPreparing, engine.getObjectsPreparing, engine.getObjectsPreparing);
  const thumbs = usePresetThumbnails(scene.terrain.seed, ready && !narrow);
  // The Objects page owns the viewport's left button (decisions.md item 7): there it orbits, or
  // selects and drags an object, and the sculpt tool waits until the Land page is back.
  const objectMode = !narrow && leftPage === 'objects';

  // Layout effects: the engine follows the page in the same commit, before the page is painted,
  // so the viewport never draws a frame of the Objects page outside object mode.
  useLayoutEffect(() => engine.setTool(narrow || objectMode ? 'orbit' : tool), [engine, tool, narrow, objectMode]);
  useEffect(() => engine.setViewOnly(narrow), [engine, narrow]);
  useLayoutEffect(() => engine.setObjectMode(objectMode), [engine, objectMode]);
  useEffect(() => engine.setBrush(brushRadius, brushStrength), [engine, brushRadius, brushStrength]);
  useEffect(() => engine.setPreviewScale(previewScale), [engine, previewScale]);
  useEffect(() => savePrefs({ brushRadius, brushStrength, previewScale }), [brushRadius, brushStrength, previewScale]);

  useEffect(() => {
    const id = window.setInterval(() => {
      const ms = engine.getPreviewMs();
      setPreviewMs(ms > 0 ? Math.round(ms * 10) / 10 : null);
    }, 1000);
    return () => window.clearInterval(id);
  }, [engine]);

  const copyLink = useCallback(async () => {
    const url = sceneToUrl(getScene());
    try {
      window.history.replaceState(window.history.state, '', url);
    } catch {
      // Some embedded contexts forbid it; the copied link is what matters.
    }
    if (await copyText(url)) {
      setLinkFallback(null);
      showToast('Link copied: it reopens this exact scene');
    } else {
      setLinkFallback(url);
    }
  }, []);

  /** Hides the strip and remembers that this browser has met it; the close control and Escape say where it went. */
  const closeGallery = useCallback((withToast: boolean) => {
    setGalleryOpen(false);
    saveGalleryDismissed();
    if (withToast) showToast(SAMPLES_DISMISSED_TOAST);
  }, []);

  const download = useCallback(async () => {
    try {
      const name = await engine.download();
      if (name) showToast(`Downloading ${name}`);
    } catch (err) {
      console.error('[cairn] download failed', err);
      showToast('Could not save the PNG, please try again', { tone: 'info' });
    }
  }, [engine]);

  const actions = useMemo<StudioActions>(() => {
    /** A change to the selected object; nothing without a selection. */
    const changeSelected = (patch: Partial<SceneObject>, coalesceKey?: string) => {
      const i = engine.getSelection();
      if (i !== null) updateScene((s) => withObjectChanged(s, i, patch), coalesceKey ? { coalesceKey, gesture: true } : undefined);
    };
    return {
      // Framing and suggested look (Dunes: sandstone, no water) land in the same undo step.
      onTerrainPreset: (id) => updateScene((s) => keepEyeAboveWater(withTerrainPreset(s, id))),
      // A new seed for the same preset; sculpting is cleared, the shape and objects stay
      // (terrain-shaping R6.2, objects spec R10.1).
      onRandomize: () => updateScene((s) => withTerrainSeed(s, randomSeed())),
      onTool: setTool,
      onBrushRadius: setBrushRadius,
      onBrushStrength: setBrushStrength,
      onSun: (sun) => updateScene((s) => ({ ...s, sky: { ...s.sky, sun } }), { coalesceKey: 'sun', gesture: true }),
      // A drag or slider gesture ended: the next one is its own undo step, however soon it starts.
      // Until then the gesture's updates are one step however long it pauses (gesture: true).
      onSunCommit: endCoalesce,
      onSliderCommit: endCoalesce,
      // Colours, sun, haze, clouds and fog together: one undo step.
      onSkyPreset: (id) => updateScene((s) => withSkyPreset(s, id)),
      onHaze: (haze) => updateScene((s) => ({ ...s, sky: { ...s.sky, haze } }), { coalesceKey: 'haze', gesture: true }),
      // A Shape slider: snapped like a link, one undo step per gesture (onSliderCommit ends it);
      // the engine rebuilds the terrain at most once per frame.
      onShape: (patch) => updateScene((s) => withShape(s, patch), { coalesceKey: shapeCoalesceKey(patch), gesture: true }),
      onAtmosphere: (patch) =>
        updateScene((s) => ({ ...s, sky: withAtmosphere(s.sky, patch) }), { coalesceKey: atmosphereKey(patch), gesture: true }),
      onMaterial: (id) => updateScene((s) => ({ ...s, material: { id } })),
      // Water that would cover the eye lifts the camera in the same update.
      onWaterToggle: (enabled) => updateScene((s) => keepEyeAboveWater(withWaterSwitched(s, enabled))),
      // Setting a level means wanting water, so the slider also switches it on.
      onWaterLevel: (level) =>
        updateScene(
          (s) => keepEyeAboveWater({ ...s, water: { enabled: true, level: clamp(level, WATER_LEVEL_MIN, WATER_LEVEL_MAX) } }),
          { coalesceKey: 'water-level', gesture: true },
        ),
      onOrbit: (dYaw, dPitch) => engine.orbit(dYaw, dPitch),
      // A camera move, so not an undo step.
      onResetView: () =>
        updateScene(
          (s) => keepEyeAboveWater({ ...s, camera: { ...DEFAULT_SCENE.camera, ...PRESET_VIEWS[s.terrain.preset] } }),
          { history: 'skip' },
        ),
      onPreviewScale: setPreviewScale,
      onRender: () => engine.startRender(),
      onCancelRender: () => engine.cancelRender(),
      onDownload: () => void download(),
      onCopyLink: () => void copyLink(),
      onBackToEdit: () => engine.backToEdit(),
      onUndo: undoKeepingView,
      onRedo: redoKeepingView,
      onDismissLinkFallback: () => setLinkFallback(null),
      onLeftPage: (page) => {
        endCoalesce();
        setLeftPage(page);
      },
      onAddObject: (kind) => engine.addObject(kind),
      onSelectObject: (index) => engine.setSelection(index),
      onDuplicateObject: () => {
        const i = engine.getSelection();
        if (i === null) return;
        const before = getScene().objects.length;
        updateScene((s) => withObjectDuplicated(s, i));
        if (getScene().objects.length > before) engine.setSelection(before);
      },
      onDeleteObject: () => {
        const i = engine.getSelection();
        if (i === null) return;
        engine.setSelection(null);
        updateScene((s) => withObjectRemoved(s, i));
      },
      onObjectMaterial: (material) => changeSelected({ material }),
      onObjectSize: (size) => changeSelected({ size }, 'object-size'),
      onObjectLift: (lift) => changeSelected({ lift }, 'object-lift'),
      onObjectTurn: (yaw) => changeSelected({ yaw }, 'object-turn'),
      // The whole scene, one undo step; any render is left by the store change (Engine.onStore).
      // Opening the sample already open only brings its view back (the camera is not an undo step).
      // The selection is cleared first, as Delete does: the sample's objects are not the one picked.
      onOpenSample: (id) => {
        const sample = sampleById(id);
        if (!sample) return;
        engine.setSelection(null);
        updateScene(() => withSample(sample));
        saveGalleryDismissed();
        showToast(sampleOpenedToast(sample.name));
      },
      onToggleGallery: () => {
        if (galleryOpenRef.current) closeGallery(false);
        else setGalleryOpen(true);
      },
      onDismissGallery: () => closeGallery(true),
    };
  }, [engine, copyLink, download, closeGallery]);

  useShortcuts(
    {
      render: () => {
        if (engine.getStatus().phase !== 'rendering') engine.startRender();
      },
      // Escape does the first that applies: the link fallback, the render, the object selection
      // (objects R9.2), the samples strip (sample-gallery R3.12; never in the phone viewer).
      escape: () => {
        switch (
          escapeTarget({
            linkFallback: linkFallback !== null,
            renderPhase: engine.getStatus().phase,
            selection: engine.getSelection(),
            galleryOpen: galleryOpen && !narrow,
          })
        ) {
          case 'linkFallback':
            setLinkFallback(null);
            break;
          case 'render':
            engine.backToEdit();
            break;
          case 'selection':
            engine.setSelection(null);
            break;
          case 'gallery':
            closeGallery(true);
            break;
        }
      },
      // A tool key picks the tool and brings the Land page back, where the tool is (R9.3).
      tool: (t) => {
        setTool(t);
        setToolKey((k) => k + 1);
        actions.onLeftPage('land');
      },
      // Delete and Backspace remove the selected object, only on the Objects page (R9.1).
      deleteObject: () => {
        if (objectMode && engine.getSelection() !== null) actions.onDeleteObject();
      },
      brushSize: (d) => setBrushRadius((r) => Math.min(BRUSH_RADIUS_MAX, Math.max(BRUSH_RADIUS_MIN, r + d))),
      undo: undoKeepingView,
      redo: redoKeepingView,
    },
    !narrow,
  );

  const { terrain, sky, camera, material, water } = scene;
  const terrainModel = useMemo(
    () => ({
      seed: terrain.seed,
      preset: terrain.preset,
      strokeCount: terrain.strokes.length,
      shape: terrain.shape,
      presets: TERRAIN_PRESET_IDS.map((id) => ({
        id,
        label: TERRAIN_PRESETS[id].label,
        description: TERRAIN_PRESETS[id].description,
        note: PRESET_LOOKS[id]?.note ?? PRESET_DEFAULT_NOTE,
        thumbnail: thumbs[id],
      })),
    }),
    [terrain.seed, terrain.preset, terrain.strokes.length, terrain.shape, thumbs],
  );
  const sculptModel = useMemo(
    () => ({ tool, radius: brushRadius, strength: brushStrength, toolKey }),
    [tool, brushRadius, brushStrength, toolKey],
  );
  const skyModel = useMemo(
    () => ({
      preset: sky.preset,
      presets: SKY_OPTIONS,
      sun: sky.sun,
      haze: sky.haze,
      cameraYaw: camera.yaw,
      atmosphere: sky.atmosphere,
    }),
    [sky, camera.yaw],
  );
  const materialModel = useMemo(() => ({ id: material.id, options: MATERIAL_OPTIONS }), [material.id]);
  const frame = useMemo<FrameRect | null>(
    () => (frameFit ? { x: frameFit.x, y: frameFit.y, w: frameFit.w, h: frameFit.h } : null),
    [frameFit],
  );
  const objectsModel = useMemo<ObjectsModel>(
    () => ({
      objects: scene.objects,
      selected: selection,
      kinds: OBJECT_KIND_OPTIONS,
      materials: OBJECT_MATERIAL_OPTIONS,
      max: OBJECT_COUNT_MAX,
    }),
    [scene.objects, selection],
  );
  const sampleThumbs = useSampleThumbnails(engine, ready && !narrow && galleryOpen);
  const opened = useMemo(() => matchingSample(scene), [scene]);
  const gallerySampleList = useMemo(() => gallerySamples(sampleThumbs), [sampleThumbs]);
  const galleryModel = useMemo(
    () => ({ samples: gallerySampleList, open: galleryOpen, openedId: opened?.id ?? null }),
    [gallerySampleList, galleryOpen, opened],
  );
  const viewModel = useMemo(
    () => ({ yaw: camera.yaw, pitch: camera.pitch, distance: camera.distance, previewScale }),
    [camera.yaw, camera.pitch, camera.distance, previewScale],
  );

  const model: StudioModel = {
    terrain: terrainModel,
    sculpt: sculptModel,
    sky: skyModel,
    material: materialModel,
    water,
    view: viewModel,
    history,
    render: status,
    toast,
    linkFallback,
    previewMs,
    frame,
    leftPage,
    objects: objectsModel,
    objectsPreparing,
    gallery: galleryModel,
  };

  return <Studio model={model} actions={actions} viewport={<CanvasHost canvas={engine.canvas} />} />;
}
