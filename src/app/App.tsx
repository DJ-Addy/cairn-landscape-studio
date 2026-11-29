/**
 * The connected studio: reads the scene store and the engine, maps them into the
 * presentational Studio's model, and turns its actions into store updates and engine calls.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { MATERIALS } from '../materials/materials';
import { BRUSH_RADIUS_MAX, BRUSH_RADIUS_MIN, WATER_LEVEL_MAX, WATER_LEVEL_MIN } from '../scene/constants';
import { DEFAULT_SCENE } from '../scene/defaults';
import { clamp } from '../scene/math';
import { sceneToUrl } from '../scene/serialize';
import { endCoalesce, getScene, redo, undo, updateScene, useHistory, useScene } from '../scene/store';
import { MATERIAL_IDS, SKY_PRESET_IDS, TERRAIN_PRESET_IDS } from '../scene/types';
import { SKY_PRESETS } from '../sky/presets';
import { randomSeed, TERRAIN_PRESETS } from '../terrain';
import { copyText } from '../export/clipboard';
import { Studio } from '../ui/Studio';
import type {
  AtmospherePatch,
  FrameRect,
  MaterialOption,
  PreviewScale,
  SkyPresetOption,
  StudioActions,
  StudioModel,
  Tool,
} from '../ui/types';
import { NARROW_QUERY, useMediaQuery } from '../ui/useMediaQuery';
import type { Engine } from './engine';
import { loadPrefs, savePrefs } from './prefs';
import { useShortcuts } from './shortcuts';
import { PRESET_LOOKS, PRESET_VIEWS, withTerrainPreset, withWaterSwitched } from './presetViews';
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

export function App({ engine, ready }: { engine: Engine; ready: boolean }) {
  const scene = useScene();
  const history = useHistory();
  const status = useSyncExternalStore(engine.subscribeStatus, engine.getStatus, engine.getStatus);
  const narrow = useMediaQuery(NARROW_QUERY);

  const [prefs] = useState(loadPrefs);
  const [tool, setTool] = useState<Tool>('orbit');
  const [brushRadius, setBrushRadius] = useState(prefs.brushRadius);
  const [brushStrength, setBrushStrength] = useState(prefs.brushStrength);
  const [previewScale, setPreviewScale] = useState<PreviewScale>(prefs.previewScale);
  const toast = useToast();
  const frameFit = useSyncExternalStore(engine.subscribeFrame, engine.getFrameFit, engine.getFrameFit);
  const [linkFallback, setLinkFallback] = useState<string | null>(null);
  const [previewMs, setPreviewMs] = useState<number | null>(null);
  const thumbs = usePresetThumbnails(scene.terrain.seed, ready && !narrow);

  useEffect(() => engine.setTool(narrow ? 'orbit' : tool), [engine, tool, narrow]);
  useEffect(() => engine.setViewOnly(narrow), [engine, narrow]);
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

  const download = useCallback(async () => {
    try {
      const name = await engine.download();
      if (name) showToast(`Downloading ${name}`);
    } catch (err) {
      console.error('[cairn] download failed', err);
      showToast('Could not save the PNG, please try again', { tone: 'info' });
    }
  }, [engine]);

  const actions = useMemo<StudioActions>(
    () => ({
      // Framing and suggested look (Dunes: sandstone, no water) land in the same undo step.
      onTerrainPreset: (id) => updateScene((s) => keepEyeAboveWater(withTerrainPreset(s, id))),
      onRandomize: () =>
        updateScene((s) => ({ ...s, terrain: { seed: randomSeed(), preset: s.terrain.preset, strokes: [] } })),
      onTool: setTool,
      onBrushRadius: setBrushRadius,
      onBrushStrength: setBrushStrength,
      onSun: (sun) => updateScene((s) => ({ ...s, sky: { ...s.sky, sun } }), { coalesceKey: 'sun' }),
      // A drag or slider gesture ended: the next one is its own undo step, however soon it starts.
      onSunCommit: endCoalesce,
      onSliderCommit: endCoalesce,
      // Colours, sun, haze, clouds and fog together: one undo step.
      onSkyPreset: (id) => updateScene((s) => withSkyPreset(s, id)),
      onHaze: (haze) => updateScene((s) => ({ ...s, sky: { ...s.sky, haze } }), { coalesceKey: 'haze' }),
      onAtmosphere: (patch) =>
        updateScene((s) => ({ ...s, sky: withAtmosphere(s.sky, patch) }), { coalesceKey: atmosphereKey(patch) }),
      onMaterial: (id) => updateScene((s) => ({ ...s, material: { id } })),
      // Water that would cover the eye lifts the camera in the same update.
      onWaterToggle: (enabled) => updateScene((s) => keepEyeAboveWater(withWaterSwitched(s, enabled))),
      // Setting a level means wanting water, so the slider also switches it on.
      onWaterLevel: (level) =>
        updateScene(
          (s) => keepEyeAboveWater({ ...s, water: { enabled: true, level: clamp(level, WATER_LEVEL_MIN, WATER_LEVEL_MAX) } }),
          { coalesceKey: 'water-level' },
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
    }),
    [engine, copyLink, download],
  );

  useShortcuts(
    {
      render: () => {
        if (engine.getStatus().phase !== 'rendering') engine.startRender();
      },
      escape: () => {
        if (linkFallback) setLinkFallback(null);
        else engine.backToEdit();
      },
      tool: setTool,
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
      presets: TERRAIN_PRESET_IDS.map((id) => ({
        id,
        label: TERRAIN_PRESETS[id].label,
        description: TERRAIN_PRESETS[id].description,
        note: PRESET_LOOKS[id]?.note,
        thumbnail: thumbs[id],
      })),
    }),
    [terrain.seed, terrain.preset, terrain.strokes.length, thumbs],
  );
  const sculptModel = useMemo(
    () => ({ tool, radius: brushRadius, strength: brushStrength }),
    [tool, brushRadius, brushStrength],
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
  };

  return <Studio model={model} actions={actions} viewport={<CanvasHost canvas={engine.canvas} />} />;
}
