/**
 * The studio engine: everything between the scene store and the renderer that is not React.
 * It owns the canvas and the CairnRenderer, keeps the live heightmap in sync, runs the
 * on-demand preview loop, turns pointer input on the viewport into orbit, zoom and sculpt
 * strokes, and drives the final render job. On the Objects page (object mode) it also owns the
 * object selection, and a press on an object selects it and drags it across the land.
 */
import {
  dropSpot,
  liftToWater,
  OBJECT_SHAPES,
  objectBound,
  objectOrigin,
  pickObject,
  terrainHeightAt,
  type ObjectHit,
} from '../objects';
import { CairnRenderer, type CursorMode, type RenderJob, type RenderProgress, type RenderResult } from '../render/renderer';
import {
  CAMERA_DISTANCE_MAX,
  CAMERA_DISTANCE_MIN,
  CAMERA_PITCH_MAX,
  CAMERA_PITCH_MIN,
  FINAL_RENDER_SAMPLES,
  HEIGHT_SCALE,
  HEIGHTMAP_SIZE,
  OBJECT_COUNT_MAX,
  WORLD_HALF,
} from '../scene/constants';
import { DEFAULT_OBJECT } from '../scene/defaults';
import { cameraBasis, clamp, screenRay, type FrameFit, type Vec3 } from '../scene/math';
import { endCoalesce, getScene, subscribe, updateScene } from '../scene/store';
import type { BrushMode, ObjectKind, Scene, SceneObject } from '../scene/types';
import { pickTerrain, type TerrainHit } from '../terrain';
import { downloadBlob, renderFileName } from '../export/download';
import type { RenderStatus, Tool } from '../ui/types';
import { editedInPlace, withObjectAdded, withObjectChanged } from './objectEdits';
import { budgetFits, quantizeBrush, StrokeRecorder, strokeBudget } from './strokeRecorder';
import { showToast } from './toasts';
import { onlyShapeChanged, TerrainSync } from './terrainSync';
import { keepEyeAboveWater } from './waterGuard';

/** Degrees of orbit per CSS pixel of drag in the viewport. */
const ORBIT_GAIN = 0.3;
/** Progress updates to the interface at most this often (the job itself runs every frame). */
const PROGRESS_INTERVAL_MS = 90;
/** Once the view has been still this long (no button held), draw one full-resolution frame. */
const SETTLE_MS = 160;
/** A press that moves the pointer less than this (CSS px) on an object selects it without moving it. */
const DRAG_START_PX = 3;
/** A press released within this distance (CSS px) and time of where it began is a click (objects spec R8.4). */
const CLICK_PX = 4;
const CLICK_MS = 300;
/** The selection ring sits a little outside the object's bound, so it reads around the base. */
const RING_MARGIN = 1.08;
const RING_PAD_TEXELS = 1.5;
const VIEWPORT_LABEL = 'Landscape viewport. Drag to orbit, scroll to zoom. With the viewport focused, arrow keys orbit and plus or minus zoom.';
const VIEWPORT_LABEL_OBJECTS =
  'Landscape viewport. Click an object to select it and drag it to move it; drag elsewhere to orbit, scroll to zoom.';
/** Shown when a stroke would take the scene past what a share link can carry. */
export const SCULPT_LIMIT_NOTICE = 'This scene holds as much sculpting as a share link can carry. Undo a stroke to sculpt more.';

const wrap360 = (d: number) => ((d % 360) + 360) % 360;
const round = (v: number, places: number) => {
  const k = 10 ** places;
  return Math.round(v * k) / k;
};

interface Cursor {
  u: number;
  v: number;
  radius: number;
  mode: CursorMode;
  /** 'select': world y of the plane the ring lies on (the selected object's base). */
  y?: number;
}

/** An object being dragged: the horizontal plane through its base, the point grabbed on it, and where it started. */
interface ObjectDrag {
  index: number;
  planeY: number;
  grabX: number;
  grabZ: number;
  u: number;
  v: number;
  downX: number;
  downY: number;
  /** True once the pointer has moved DRAG_START_PX: a plain click selects without moving. */
  moving: boolean;
  /**
   * The object as the drag last left it (or found it). Any other change to the object at its
   * index (a delete, undo, a pasted link) ends the drag, so it never moves another object.
   */
  last: SceneObject;
}

function sameObject(a: SceneObject, b: SceneObject): boolean {
  return a.kind === b.kind && a.material === b.material && a.u === b.u && a.v === b.v && a.lift === b.lift && a.size === b.size && a.yaw === b.yaw;
}

/** Where a ray meets the horizontal plane y, or null when it runs parallel to it or away from it. */
function onPlane(ray: { origin: Vec3; dir: Vec3 }, y: number): Vec3 | null {
  const dy = ray.dir[1];
  if (Math.abs(dy) < 1e-6) return null;
  const t = (y - ray.origin[1]) / dy;
  if (!(t > 0) || !Number.isFinite(t)) return null;
  return [ray.origin[0] + ray.dir[0] * t, y, ray.origin[2] + ray.dir[2] * t];
}

export interface EngineHooks {
  /** Called once, on the animation frame after the first preview frame was drawn. */
  onFirstFrame?: () => void;
}

export class Engine {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: CairnRenderer;
  private readonly sync: TerrainSync;
  private scene: Scene;
  private readonly hooks: EngineHooks;

  private raf = 0;
  private dirty = true;
  /**
   * A shape-only terrain change waits for the next animation frame (terrain-shaping R5.2), so a
   * Shape drag that sends several values in one frame rebuilds once. Anything that reads the
   * live heightmap flushes it first (flushTerrain).
   */
  private terrainPending = false;
  private framesDrawn = 0;
  /** Gallery stills drawn since boot (a test hook). */
  private stillCount = 0;
  private previewScale = 0.75;
  private lastDrawAt = 0;
  /** True once the latest view has been drawn at full resolution. */
  private settled = false;
  private firstFrameReported = false;
  private cleanups: (() => void)[] = [];

  private tool: Tool = 'orbit';
  private viewOnly = false;
  private brushRadius = 16;
  private brushStrength = 0.5;
  private cursor: Cursor | null = null;
  private hover: { x: number; y: number } | null = null;
  private hoverDirty = false;

  /** On the Objects page: the viewport selects and drags objects (decisions.md item 7). */
  private objectMode = false;
  private selection: number | null = null;
  private readonly selectionListeners = new Set<() => void>();
  private objectDrag: ObjectDrag | null = null;
  /** The last primary press in object mode, to tell a click on empty ground from an orbit drag. */
  private press: { x: number; y: number; at: number } | null = null;
  /** The pointer rests on an object (object mode), for the canvas cursor. */
  private hoverObject = false;
  /** The latest preview frame lacked the scene's objects (their program is compiling): the UI says so. */
  private objectsPreparing = false;
  private readonly preparingListeners = new Set<() => void>();

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private stroke: StrokeRecorder | null = null;
  private orbitDrag = false;
  private pinchSpread = 0;
  private pendingYaw = 0;
  private pendingPitch = 0;
  private pendingZoom = 1;

  private job: RenderJob | null = null;
  private jobToken: object | null = null;
  private result: RenderResult | null = null;
  private resultSeed = 0;
  private status: RenderStatus = { phase: 'idle' };
  private lastProgressAt = 0;
  private readonly statusListeners = new Set<() => void>();
  /** Where the final render's frame sits on the canvas (CSS px), null before the first layout. */
  private frameFit: FrameFit | null = null;
  private readonly frameListeners = new Set<() => void>();

  /** Throws (with a readable message) when WebGL2 is unavailable. */
  constructor(hooks: EngineHooks = {}) {
    this.hooks = hooks;
    const canvas = document.createElement('canvas');
    canvas.tabIndex = 0;
    // It takes arrow and +/- keys itself, so it is an application region, not an image.
    canvas.setAttribute('role', 'application');
    canvas.setAttribute('aria-roledescription', '3D viewport');
    canvas.setAttribute('aria-label', VIEWPORT_LABEL);
    this.canvas = canvas;
    this.renderer = new CairnRenderer(canvas);
    this.scene = getScene();
    this.sync = new TerrainSync(this.scene.terrain);
    this.renderer.setHeightmap(this.sync.heights);
    this.renderer.setScene(this.scene);
    this.updateCanvasCursor();
  }

  start(): void {
    this.cleanups.push(subscribe(this.onStore));
    const ro = new ResizeObserver(() => {
      this.renderer.resize();
      this.dirty = true;
      // The same pointer position now points at another spot of terrain.
      this.hoverDirty = true;
      this.updateFrameFit();
    });
    ro.observe(this.canvas);
    this.cleanups.push(() => ro.disconnect());

    const c = this.canvas;
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      c.addEventListener(type, fn, opts);
      this.cleanups.push(() => c.removeEventListener(type, fn, opts));
    };
    on('pointerdown', this.onPointerDown);
    on('pointermove', this.onPointerMove);
    on('pointerup', this.onPointerUp);
    on('pointercancel', this.onPointerUp);
    on('pointerleave', this.onPointerLeave);
    on('wheel', this.onWheel, { passive: false });
    on('contextmenu', (e) => e.preventDefault());
    on('keydown', this.onKeyDown);
    const onRestored = () => {
      this.renderer.setHeightmap(this.sync.heights);
      this.dirty = true;
    };
    c.addEventListener('webglcontextrestored', onRestored);
    this.cleanups.push(() => c.removeEventListener('webglcontextrestored', onRestored));

    this.raf = requestAnimationFrame(this.frame);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    for (const fn of this.cleanups.splice(0)) fn();
    this.job?.cancel();
    this.renderer.dispose();
  }

  // ------------------------------------------------------------ settings from the UI

  setTool(tool: Tool): void {
    if (tool === this.tool) return;
    this.endStroke();
    this.tool = tool;
    this.hoverDirty = true;
    this.updateCanvasCursor();
  }

  /** Phone layout: the viewport only orbits and zooms. */
  setViewOnly(viewOnly: boolean): void {
    this.viewOnly = viewOnly;
    this.hoverDirty = true;
    this.updateCanvasCursor();
  }

  /**
   * The Objects page is showing (and this is not the phone viewer): a press on an object selects
   * it and drags it. Turning it off ends any drag and clears the selection (objects spec R8.6).
   */
  setObjectMode(on: boolean): void {
    if (on === this.objectMode) return;
    this.endObjectDrag();
    this.objectMode = on;
    if (!on) this.setSelection(null);
    // Objects are about to be added: their programs compile from now on, not after the plain final.
    else this.renderer.prepareObjects();
    this.hoverObject = false;
    this.hoverDirty = true;
    this.canvas.setAttribute('aria-label', on ? VIEWPORT_LABEL_OBJECTS : VIEWPORT_LABEL);
    this.updateCanvasCursor();
  }

  readonly subscribeSelection = (listener: () => void): (() => void) => {
    this.selectionListeners.add(listener);
    return () => this.selectionListeners.delete(listener);
  };

  /** The selected object's index, or null. UI state: never part of the scene or its link. */
  readonly getSelection = (): number | null => this.selection;

  /** Selects an object (only in object mode, and only an index that exists), or clears with null. */
  setSelection(index: number | null): void {
    const valid = this.objectMode && index !== null && Number.isInteger(index) && index >= 0 && index < this.scene.objects.length;
    const next = valid ? index : null;
    if (next === this.selection) return;
    // A drag moves the selected object only: clearing or changing the selection (Escape, Delete)
    // ends it, and its moves so far stay one undo step.
    if (this.objectDrag && next !== this.objectDrag.index) this.endObjectDrag();
    // Another object means another gesture: a slider drag on one never merges with one on the next.
    endCoalesce();
    this.selection = next;
    this.hoverDirty = true;
    for (const l of [...this.selectionListeners]) l();
  }

  /**
   * Adds an object of this kind where the ray through the centre of the final frame meets the
   * land (the middle of the tile when it misses), stepped clear of objects already there and
   * lifted to the water surface when it would land under the water; one undo step; selects it.
   */
  addObject(kind: ObjectKind): void {
    const s = this.scene;
    if (!this.objectMode || s.objects.length >= OBJECT_COUNT_MAX) return;
    const basis = cameraBasis(s.camera);
    this.flushTerrain();
    const hit = pickTerrain(this.sync.heights, basis.position, basis.forward);
    const at = dropSpot(s.objects, hit ? { u: hit.u, v: hit.v } : { u: 0.5, v: 0.5 });
    let lift = DEFAULT_OBJECT.lift;
    if (s.water.enabled) {
      const base = terrainHeightAt(this.sync.heights, (2 * at.u - 1) * WORLD_HALF, (2 * at.v - 1) * WORLD_HALF);
      lift = Math.max(lift, liftToWater(base, s.water.level * HEIGHT_SCALE));
    }
    updateScene((sc) => withObjectAdded(sc, { ...DEFAULT_OBJECT, kind, u: at.u, v: at.v, lift }));
    if (this.scene.objects.length > s.objects.length) this.setSelection(this.scene.objects.length - 1);
  }

  /** Test hook: each object's bounding-sphere centre in world space, seated on the live heightmap. */
  objectCentres(): Vec3[] {
    this.flushTerrain();
    return this.scene.objects.map((o) => objectBound(o, objectOrigin(this.sync.heights, o)).centre);
  }

  /** Test hook: the scene has objects but the preview still draws without them (their program is compiling). */
  objectsPending(): boolean {
    return this.renderer.objectsPending();
  }

  readonly subscribeObjectsPreparing = (listener: () => void): (() => void) => {
    this.preparingListeners.add(listener);
    return () => this.preparingListeners.delete(listener);
  };

  /** True while the live preview shows the scene without its objects because their program is compiling. */
  readonly getObjectsPreparing = (): boolean => this.objectsPreparing;

  private updateObjectsPreparing(): void {
    const next = this.renderer.objectsPending();
    if (next === this.objectsPreparing) return;
    this.objectsPreparing = next;
    for (const l of [...this.preparingListeners]) l();
  }

  setBrush(radius: number, strength: number): void {
    this.brushRadius = radius;
    this.brushStrength = strength;
    this.hoverDirty = true;
  }

  setPreviewScale(scale: number): void {
    this.previewScale = scale;
    this.renderer.setPreviewScale(scale);
    this.dirty = true;
  }

  getPreviewMs(): number {
    return this.renderer.getStats().previewMs;
  }

  /** Test hook: a position-weighted sum of the live heightmap, so any edit changes it. */
  heightChecksum(): number {
    this.flushTerrain();
    const h = this.sync.heights;
    let sum = 0;
    for (let i = 0; i < h.length; i++) sum += h[i] * ((i % 251) + 1);
    return sum;
  }

  /** Test hook: preview frames drawn since boot. */
  previewFrames(): number {
    return this.framesDrawn;
  }

  /**
   * True when nothing is moving (sample-gallery spec, the thumbnails' quiet view): no final render
   * job, status idle, the renderer in 'preview', no pointer held on the viewport, no sculpt stroke
   * or object drag, no orbit or zoom input pending, nothing waiting to be drawn, the resting frame
   * already sharpened, and no preview frame drawn in the last SETTLE_MS.
   */
  isQuiet(): boolean {
    return (
      !this.job &&
      this.status.phase === 'idle' &&
      this.renderer.mode === 'preview' &&
      this.pointers.size === 0 &&
      !this.stroke &&
      !this.objectDrag &&
      !this.orbitDrag &&
      this.pinchSpread === 0 &&
      this.pendingYaw === 0 &&
      this.pendingPitch === 0 &&
      this.pendingZoom === 1 &&
      !this.dirty &&
      this.settled &&
      performance.now() - this.lastDrawAt >= SETTLE_MS
    );
  }

  /**
   * Starts a gallery still of another scene over its own heightmap (CairnRenderer.startStill)
   * while the view is quiet; 'busy' otherwise. Leaves the live view alone and does not mark it
   * dirty; collect the pixels with readStill in a later task.
   */
  startStill(scene: Scene, heights: Float32Array, width: number, height: number): 'started' | 'busy' | 'failed' {
    if (!this.isQuiet()) return 'busy';
    return this.renderer.startStill(scene, heights, width, height);
  }

  /** The started still's pixels once the GPU has drawn them ('pending' until then). */
  readStill(): ReturnType<CairnRenderer['readStill']> {
    const r = this.renderer.readStill();
    if (r.status === 'ok') this.stillCount++;
    return r;
  }

  /** Test hook: gallery stills rendered since boot. */
  stillsDrawn(): number {
    return this.stillCount;
  }

  /** Orbit by a delta in degrees; applied on the next frame (coalesced with other input). */
  orbit(dYaw: number, dPitch: number): void {
    this.pendingYaw += dYaw;
    this.pendingPitch += dPitch;
  }

  // ------------------------------------------------------------ final-frame guides

  readonly subscribeFrame = (listener: () => void): (() => void) => {
    this.frameListeners.add(listener);
    return () => this.frameListeners.delete(listener);
  };

  /** The final render's frame on the canvas in CSS pixels (stable object until it changes). */
  readonly getFrameFit = (): FrameFit | null => this.frameFit;

  private updateFrameFit(): void {
    const next = this.canvas.clientWidth > 0 && this.canvas.clientHeight > 0 ? this.renderer.getFrameFit() : null;
    const prev = this.frameFit;
    const same =
      prev === next ||
      (prev !== null &&
        next !== null &&
        prev.x === next.x &&
        prev.y === next.y &&
        prev.w === next.w &&
        prev.h === next.h &&
        prev.fovScale === next.fovScale);
    if (same) return;
    this.frameFit = next;
    for (const l of [...this.frameListeners]) l();
  }

  // ------------------------------------------------------------ render job

  readonly subscribeStatus = (listener: () => void): (() => void) => {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  };

  readonly getStatus = (): RenderStatus => this.status;

  startRender(): void {
    if (this.job) return;
    // Orbit or zoom input from this same frame (a wheel tick, an arrow key, trackpad momentum)
    // lands now, so the render freezes the latest view instead of being cancelled by it.
    this.applyPendingCamera();
    // A Shape change from this same frame lands too, so the render shows the latest terrain.
    this.flushTerrain();
    if (this.result) this.clearResult();
    this.endStroke();
    this.releasePointers();
    this.setCursor(null);
    const token = {};
    this.jobToken = token;
    this.lastProgressAt = 0;
    this.resultSeed = this.scene.terrain.seed;
    this.setStatus({
      phase: 'rendering',
      stage: 'coarse',
      progress: 0,
      samples: 0,
      targetSamples: FINAL_RENDER_SAMPLES,
      elapsedMs: 0,
      objects: this.scene.objects.length > 0,
    });
    const job = this.renderer.startFinalRender({ onProgress: (p) => this.onProgress(token, p) });
    this.job = job;
    job.done.then(
      (result) => this.onJobDone(job, result),
      (err: unknown) => {
        console.error('[cairn] render failed', err);
        this.onJobDone(job, null);
      },
    );
  }

  cancelRender(): void {
    const job = this.job;
    if (!job) return;
    this.job = null;
    this.jobToken = null;
    job.cancel();
    this.setStatus({ phase: 'idle' });
    this.dirty = true;
  }

  /** Leaves the render (running or finished) and returns to the live preview. */
  backToEdit(): void {
    if (this.job) {
      this.cancelRender();
      return;
    }
    if (this.result) {
      this.clearResult();
      this.renderer.showPreview();
      this.setStatus({ phase: 'idle' });
      this.dirty = true;
    }
  }

  /** Downloads the finished render as cairn-<seed>.png. Resolves to the file name, or null without a render. */
  async download(): Promise<string | null> {
    const result = this.result;
    if (!result) return null;
    const name = renderFileName(this.resultSeed);
    downloadBlob(await result.toBlob(), name);
    return name;
  }

  private onProgress(token: object, p: RenderProgress): void {
    if (token !== this.jobToken || p.stage === 'done' || p.stage === 'cancelled') return;
    const now = performance.now();
    const prev = this.status;
    const stageChanged = prev.phase !== 'rendering' || prev.stage !== p.stage || prev.samples !== p.samples;
    if (!stageChanged && now - this.lastProgressAt < PROGRESS_INTERVAL_MS) return;
    this.lastProgressAt = now;
    this.setStatus({
      phase: 'rendering',
      stage: p.stage,
      progress: p.progress,
      samples: p.samples,
      targetSamples: p.targetSamples,
      elapsedMs: p.elapsedMs,
      objects: prev.phase === 'rendering' ? prev.objects : undefined,
    });
  }

  private onJobDone(job: RenderJob, result: RenderResult | null): void {
    if (this.job !== job) return;
    this.job = null;
    this.jobToken = null;
    if (result) {
      this.result = result;
      this.setStatus({
        phase: 'result',
        width: result.width,
        height: result.height,
        samples: result.samples,
        elapsedMs: result.elapsedMs,
      });
    } else {
      this.setStatus({ phase: 'idle' });
      this.dirty = true;
    }
  }

  private clearResult(): void {
    this.result = null;
  }

  private setStatus(status: RenderStatus): void {
    this.status = status;
    // Back in the preview: the selection ring (or brush) comes back without waiting for the pointer.
    if (status.phase === 'idle') this.hoverDirty = true;
    for (const l of [...this.statusListeners]) l();
  }

  // ------------------------------------------------------------ scene sync and the loop

  private readonly onStore = (): void => {
    const next = getScene();
    if (next === this.scene) return;
    const prev = this.scene;
    this.scene = next;
    if (next.terrain !== prev.terrain) {
      // A Shape slider step waits for the frame; any other terrain change (and with it any
      // pending shape, since the sync goes to the latest scene) is applied at once.
      if (onlyShapeChanged(prev.terrain, next.terrain)) this.terrainPending = true;
      else this.syncTerrain();
    }
    // A new view (wheel zoom, arrow keys, reset) moves the terrain under a resting pointer.
    if (next.camera !== prev.camera) this.hoverDirty = true;
    if (next.objects !== prev.objects) {
      // The selection ring follows its object; the selection follows undo, redo and links.
      this.hoverDirty = true;
      // Anything but the drag itself changing the dragged object (a delete, undo or redo, a
      // pasted link) ends the drag, so it never goes on to move whatever now has that index.
      const d = this.objectDrag;
      if (d && next.objects[d.index] !== d.last) this.endObjectDrag();
      this.followSelection(prev.objects, next.objects);
    }
    this.renderer.setScene(next);
    this.dirty = true;
    // Editing anything leaves a running or finished render and returns to the preview.
    if (this.status.phase !== 'idle') this.backToEdit();
  };

  /** Brings the live heightmap up to the scene's terrain, rebuilding it when that is needed. */
  private syncTerrain(): void {
    this.terrainPending = false;
    if (this.sync.sync(this.scene.terrain)) {
      // A rebuild mid-stroke (say, undo pressed while dragging) keeps the dabs drawn so far.
      this.stroke?.replayOnto(this.sync.heights);
      this.stroke?.takeDirty();
      this.renderer.setHeightmap(this.sync.heights);
      this.hoverDirty = true;
      this.dirty = true;
    }
  }

  /** Applies a deferred Shape change now, before something reads the live heightmap. */
  private flushTerrain(): void {
    if (this.terrainPending) this.syncTerrain();
  }

  private readonly frame = (): void => {
    this.raf = requestAnimationFrame(this.frame);
    if (this.framesDrawn > 0 && !this.firstFrameReported) {
      this.firstFrameReported = true;
      this.hooks.onFirstFrame?.();
    }
    this.applyPendingCamera();
    // At most one Shape rebuild per frame, drawn in this same frame.
    this.flushTerrain();
    if (this.stroke) {
      const rect = this.stroke.takeDirty();
      if (rect) {
        this.renderer.updateHeightmap(this.sync.heights, rect);
        this.dirty = true;
        this.hoverDirty = true;
      }
    }
    if (this.hoverDirty) this.updateBrushCursor();
    if (this.job || this.status.phase !== 'idle' || this.renderer.mode !== 'preview') return;
    if (this.canvas.clientWidth === 0 || this.canvas.clientHeight === 0) return;
    // A scene with objects first shows the lit terrain; redraw once the objects program is ready.
    if (this.renderer.pollObjects()) this.dirty = true;
    const now = performance.now();
    if (this.dirty) {
      this.dirty = false;
      this.renderer.resize();
      this.renderer.renderPreview();
      this.framesDrawn++;
      this.lastDrawAt = now;
      this.settled = this.previewScale >= 1;
      this.updateObjectsPreparing();
    } else if (!this.settled && this.pointers.size === 0 && now - this.lastDrawAt >= SETTLE_MS) {
      // Interaction runs at the preview scale; the still frame sharpens to full resolution.
      this.settled = true;
      this.renderer.renderPreview({ scale: 1 });
    }
  };

  /**
   * Keeps the selection on its object when the objects change (objects spec R8.7): an object
   * found again unchanged elsewhere (undo or redo of a delete) keeps it; one edited in place
   * (a drag, a slider, the undo of either: the same number of objects, the same kind at the
   * index and every other object unchanged) keeps its index; anything else clears it, an index
   * past the end and a whole new set of objects (a sample opened, a pasted link, the undo of
   * either) included, so Delete and the Objects controls never act on an object nobody picked.
   */
  private followSelection(prev: readonly SceneObject[], next: readonly SceneObject[]): void {
    const i = this.selection;
    if (i === null) return;
    const was = prev[i];
    if (!was) return this.setSelection(null);
    const found = next.flatMap((o, j) => (sameObject(o, was) ? [j] : []));
    if (found.length === 1) this.setSelection(found[0]);
    else if (editedInPlace(prev, next, i)) this.setSelection(i);
    else this.setSelection(null);
  }

  private applyPendingCamera(): void {
    const dYaw = this.pendingYaw;
    const dPitch = this.pendingPitch;
    const zoom = this.pendingZoom;
    if (dYaw === 0 && dPitch === 0 && zoom === 1) return;
    this.pendingYaw = 0;
    this.pendingPitch = 0;
    this.pendingZoom = 1;
    // Camera moves are not undo steps (undo restores everything but the live camera).
    updateScene(
      (s) => {
        const c = s.camera;
        // Same grid as normalizeScene (0.1 degree, 0.001 distance), so a link reopens exactly this view.
        const yaw = round(wrap360(c.yaw + dYaw), 1);
        const pitch = round(clamp(c.pitch + dPitch, CAMERA_PITCH_MIN, CAMERA_PITCH_MAX), 1);
        const distance = round(clamp(c.distance * zoom, CAMERA_DISTANCE_MIN, CAMERA_DISTANCE_MAX), 3);
        if (yaw === c.yaw && pitch === c.pitch && distance === c.distance) return s;
        // Tilting or zooming down to the water stops with the eye just above it.
        return keepEyeAboveWater({ ...s, camera: { ...c, yaw: yaw === 360 ? 0 : yaw, pitch, distance } });
      },
      { history: 'skip' },
    );
  }

  // ------------------------------------------------------------ brush cursor and picking

  /** The camera ray under a point of the canvas, through the preview's lens. */
  private pointerRay(clientX: number, clientY: number): { origin: Vec3; dir: Vec3 } | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
    // The preview widens its field of view so the final frame fits inside the canvas; pick through the same lens.
    const fovScale = this.renderer.getFrameFit().fovScale;
    return screenRay(cameraBasis(this.scene.camera), ndcX, ndcY, rect.width / rect.height, fovScale);
  }

  private pick(clientX: number, clientY: number): TerrainHit | null {
    const ray = this.pointerRay(clientX, clientY);
    return ray ? pickTerrain(this.sync.heights, ray.origin, ray.dir) : null;
  }

  /** The object under the pointer, if it is nearer than the land there (objects spec R8.1). */
  private pickObjectAt(clientX: number, clientY: number): ObjectHit | null {
    if (this.scene.objects.length === 0) return null;
    const ray = this.pointerRay(clientX, clientY);
    if (!ray) return null;
    const hit = pickObject(this.scene.objects, this.sync.heights, ray.origin, ray.dir);
    if (!hit) return null;
    const ground = pickTerrain(this.sync.heights, ray.origin, ray.dir);
    if (ground) {
      const [x, y, z] = ground.position;
      const t = Math.hypot(x - ray.origin[0], y - ray.origin[1], z - ray.origin[2]);
      if (t < hit.t) return null;
    }
    return hit;
  }

  private sculpting(): boolean {
    return this.tool !== 'orbit' && !this.viewOnly && this.status.phase === 'idle';
  }

  private updateBrushCursor(): void {
    this.hoverDirty = false;
    let next: Cursor | null = null;
    if (this.objectMode) {
      next = this.selectionRing();
      const idle = !this.orbitDrag && !this.objectDrag && this.pinchSpread === 0 && this.interactive();
      const over = !!this.hover && idle && this.pickObjectAt(this.hover.x, this.hover.y) !== null;
      if (over !== this.hoverObject) {
        this.hoverObject = over;
        this.updateCanvasCursor();
      }
    } else if (this.sculpting() && this.hover && !this.orbitDrag && this.pinchSpread === 0) {
      const hit = this.pick(this.hover.x, this.hover.y);
      if (hit) {
        const { radius } = quantizeBrush(this.brushRadius, this.brushStrength);
        next = { u: hit.u, v: hit.v, radius, mode: this.tool as BrushMode };
      }
    }
    this.setCursor(next);
  }

  /**
   * A ring around the selected object's base, in the live preview only (R8.8). It lies on the
   * horizontal plane through the base (the ground under its centre, raised by a positive lift),
   * so on a ridge, a cliff or the water it still rings the object instead of streaking the land.
   */
  private selectionRing(): Cursor | null {
    const i = this.selection;
    const obj = i === null ? undefined : this.scene.objects[i];
    if (!obj || this.status.phase !== 'idle') return null;
    const r = OBJECT_SHAPES[obj.kind].bound.r * obj.size * RING_MARGIN; // world units
    const ground = terrainHeightAt(this.sync.heights, (2 * obj.u - 1) * WORLD_HALF, (2 * obj.v - 1) * WORLD_HALF);
    const y = Math.round((ground + Math.max(obj.lift, 0)) * 1e5) / 1e5;
    return { u: obj.u, v: obj.v, radius: (r / (2 * WORLD_HALF)) * HEIGHTMAP_SIZE + RING_PAD_TEXELS, mode: 'select', y };
  }

  private setCursor(next: Cursor | null): void {
    const c = this.cursor;
    const same =
      c === next ||
      (c !== null && next !== null && c.u === next.u && c.v === next.v && c.radius === next.radius && c.mode === next.mode && c.y === next.y);
    if (same) return;
    this.cursor = next;
    this.renderer.setBrushCursor(next);
    this.dirty = true;
  }

  private updateCanvasCursor(): void {
    this.canvas.style.cursor =
      this.orbitDrag || this.objectDrag?.moving
        ? 'grabbing'
        : this.objectMode && (this.hoverObject || this.objectDrag)
          ? 'move'
          : this.tool !== 'orbit' && !this.viewOnly
            ? 'crosshair'
            : 'grab';
  }

  // ------------------------------------------------------------ pointer input

  private interactive(): boolean {
    return this.status.phase === 'idle' && !this.job && this.renderer.mode === 'preview';
  }

  private spread(): number {
    const pts = [...this.pointers.values()];
    return pts.length < 2 ? 0 : Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (!this.interactive()) return;
    // Picking and sculpting read the live heightmap: a Shape change still waiting lands first.
    this.flushTerrain();
    e.preventDefault();
    this.canvas.focus({ preventScroll: true });
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic or already-released pointers cannot be captured; input still works.
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.hover = { x: e.clientX, y: e.clientY };

    if (this.pointers.size >= 2) {
      this.endStroke();
      this.endObjectDrag();
      this.press = null;
      this.orbitDrag = false;
      this.pinchSpread = this.spread() || 1;
      this.hoverDirty = true;
      return;
    }
    const wantsSculpt = this.sculpting() && e.button === 0 && !e.altKey;
    if (wantsSculpt) {
      const hit = this.pick(e.clientX, e.clientY);
      if (hit) {
        // A session never holds more sculpting than its share link can carry (see strokeBudget).
        const budget = strokeBudget(this.scene.terrain.strokes);
        if (!budgetFits(budget, this.tool as BrushMode, this.brushRadius)) {
          showToast(SCULPT_LIMIT_NOTICE, { tone: 'info', ms: 5200 });
          return;
        }
        this.stroke = new StrokeRecorder(() => this.sync.heights, this.tool as BrushMode, this.brushRadius, this.brushStrength, budget);
        this.stroke.moveTo(hit.texelX, hit.texelY);
        return;
      }
    }
    // Objects page: a press on an object nearer than the land selects it and starts moving it;
    // a press anywhere else orbits, and a click there clears the selection. Right and Alt orbit.
    this.press = null;
    if (this.objectMode && !this.viewOnly && e.button === 0 && !e.altKey) {
      this.press = { x: e.clientX, y: e.clientY, at: performance.now() };
      const hit = this.pickObjectAt(e.clientX, e.clientY);
      if (hit) {
        this.setSelection(hit.index);
        this.startObjectDrag(hit.index, e.clientX, e.clientY);
        this.updateCanvasCursor();
        return;
      }
    }
    this.orbitDrag = true;
    this.hoverDirty = true;
    this.updateCanvasCursor();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    this.hover = { x: e.clientX, y: e.clientY };
    this.hoverDirty = true;
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;

    if (this.pinchSpread > 0) {
      const d = this.spread();
      if (d > 0) {
        this.pendingZoom *= this.pinchSpread / d;
        this.pinchSpread = d;
      }
      return;
    }
    if (this.objectDrag) {
      this.moveObject(this.objectDrag, e.clientX, e.clientY);
      return;
    }
    if (this.stroke) {
      const events = e.getCoalescedEvents?.() ?? [];
      for (const ev of events.length > 0 ? events : [e]) {
        const hit = this.pick(ev.clientX, ev.clientY);
        if (hit) this.stroke.moveTo(hit.texelX, hit.texelY);
      }
      return;
    }
    if (this.orbitDrag) {
      this.pendingYaw -= dx * ORBIT_GAIN;
      this.pendingPitch += dy * ORBIT_GAIN;
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.pointers.size < 2) this.pinchSpread = 0;
    if (this.pointers.size === 0) {
      this.endStroke();
      const press = this.press;
      const dragged = this.objectDrag !== null;
      this.press = null;
      this.endObjectDrag();
      // A click on empty ground clears the selection; an orbit drag keeps it (R8.4).
      if (
        this.objectMode &&
        press &&
        !dragged &&
        e.type === 'pointerup' &&
        Math.hypot(e.clientX - press.x, e.clientY - press.y) <= CLICK_PX &&
        performance.now() - press.at <= CLICK_MS
      ) {
        this.setSelection(null);
      }
      this.orbitDrag = false;
    } else if (this.pointers.size === 1 && !this.stroke) {
      // One finger left after a pinch: keep orbiting with it.
      this.orbitDrag = true;
    }
    this.hoverDirty = true;
    this.updateCanvasCursor();
  };

  private readonly onPointerLeave = (e: PointerEvent): void => {
    if (this.pointers.has(e.pointerId)) return;
    this.hover = null;
    this.hoverDirty = true;
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (!this.interactive()) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    // Trackpad pinches arrive as ctrl+wheel with small deltas.
    const gain = e.ctrlKey ? 0.01 : 0.0012;
    this.pendingZoom *= Math.exp(clamp(e.deltaY * unit, -400, 400) * gain);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.interactive() || e.ctrlKey || e.metaKey || e.altKey) return;
    const step = e.shiftKey ? 15 : 5;
    switch (e.key) {
      case 'ArrowLeft':
        this.orbit(step, 0);
        break;
      case 'ArrowRight':
        this.orbit(-step, 0);
        break;
      case 'ArrowUp':
        this.orbit(0, step);
        break;
      case 'ArrowDown':
        this.orbit(0, -step);
        break;
      case '+':
      case '=':
        this.pendingZoom *= 0.9;
        break;
      case '-':
      case '_':
        this.pendingZoom *= 1.1;
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  private startObjectDrag(index: number, clientX: number, clientY: number): void {
    const obj = this.scene.objects[index];
    if (!obj) return;
    const origin = objectOrigin(this.sync.heights, obj);
    const ray = this.pointerRay(clientX, clientY);
    const grab = ray ? onPlane(ray, origin[1]) : null;
    this.objectDrag = {
      index,
      planeY: origin[1],
      grabX: grab ? grab[0] : origin[0],
      grabZ: grab ? grab[2] : origin[2],
      u: obj.u,
      v: obj.v,
      downX: clientX,
      downY: clientY,
      moving: false,
      last: obj,
    };
  }

  /**
   * Moves the dragged object so the point grabbed on the horizontal plane through its base
   * stays under the pointer (R8.2). u and v land on the link grid; the renderer seats the object
   * on the land at every position. The whole drag is one undo step ('object-move', a gesture:
   * however long it pauses, until endObjectDrag closes it).
   */
  private moveObject(d: ObjectDrag, clientX: number, clientY: number): void {
    if (!d.moving) {
      if (Math.hypot(clientX - d.downX, clientY - d.downY) < DRAG_START_PX) return;
      d.moving = true;
      this.updateCanvasCursor();
    }
    const ray = this.pointerRay(clientX, clientY);
    const p = ray ? onPlane(ray, d.planeY) : null;
    if (!p) return;
    const u = d.u + (p[0] - d.grabX) / (2 * WORLD_HALF);
    const v = d.v + (p[2] - d.grabZ) / (2 * WORLD_HALF);
    const next = withObjectChanged(getScene(), d.index, { u, v });
    const moved = next.objects[d.index];
    if (!moved) return;
    // Recorded before the store tells onStore, which ends the drag on any other change.
    d.last = moved;
    updateScene(() => next, { coalesceKey: 'object-move', gesture: true });
  }

  /** Ends an object drag; a drag that moved the object closes its undo step. */
  private endObjectDrag(): void {
    const d = this.objectDrag;
    if (!d) return;
    this.objectDrag = null;
    if (d.moving) endCoalesce();
    this.updateCanvasCursor();
  }

  private releasePointers(): void {
    this.endObjectDrag();
    this.press = null;
    for (const id of this.pointers.keys()) {
      try {
        this.canvas.releasePointerCapture(id);
      } catch {
        // Already released.
      }
    }
    this.pointers.clear();
    this.orbitDrag = false;
    this.pinchSpread = 0;
    this.updateCanvasCursor();
  }

  /** Ends the stroke being drawn and appends it to the scene as one undo step. */
  private endStroke(): void {
    const rec = this.stroke;
    if (!rec) return;
    this.stroke = null;
    const rect = rec.takeDirty();
    if (rect) {
      this.renderer.updateHeightmap(this.sync.heights, rect);
      this.dirty = true;
    }
    if (rec.limited) showToast(SCULPT_LIMIT_NOTICE, { tone: 'info', ms: 5200 });
    const stroke = rec.toStroke();
    if (!stroke) return;
    this.sync.expectAppend(stroke);
    updateScene((s) => ({ ...s, terrain: { ...s.terrain, strokes: [...s.terrain.strokes, stroke] } }));
  }
}
