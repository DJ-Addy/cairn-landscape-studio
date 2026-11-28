/**
 * The studio engine: everything between the scene store and the renderer that is not React.
 * It owns the canvas and the CairnRenderer, keeps the live heightmap in sync, runs the
 * on-demand preview loop, turns pointer input on the viewport into orbit, zoom and sculpt
 * strokes, and drives the final render job.
 */
import { CairnRenderer, type RenderJob, type RenderProgress, type RenderResult } from '../render/renderer';
import {
  CAMERA_DISTANCE_MAX,
  CAMERA_DISTANCE_MIN,
  CAMERA_PITCH_MAX,
  CAMERA_PITCH_MIN,
  FINAL_RENDER_SAMPLES,
} from '../scene/constants';
import { cameraBasis, clamp, screenRay, type FrameFit } from '../scene/math';
import { getScene, subscribe, updateScene } from '../scene/store';
import type { BrushMode, Scene } from '../scene/types';
import { pickTerrain, type TerrainHit } from '../terrain';
import { downloadBlob, renderFileName } from '../export/download';
import type { RenderStatus, Tool } from '../ui/types';
import { budgetFits, quantizeBrush, StrokeRecorder, strokeBudget } from './strokeRecorder';
import { showToast } from './toasts';
import { TerrainSync } from './terrainSync';
import { keepEyeAboveWater } from './waterGuard';

/** Degrees of orbit per CSS pixel of drag in the viewport. */
const ORBIT_GAIN = 0.3;
/** Progress updates to the interface at most this often (the job itself runs every frame). */
const PROGRESS_INTERVAL_MS = 90;
/** Once the view has been still this long (no button held), draw one full-resolution frame. */
const SETTLE_MS = 160;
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
  mode: BrushMode;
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
  private framesDrawn = 0;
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
    canvas.setAttribute(
      'aria-label',
      'Landscape viewport. Drag to orbit, scroll to zoom. With the viewport focused, arrow keys orbit and plus or minus zoom.',
    );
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
    const h = this.sync.heights;
    let sum = 0;
    for (let i = 0; i < h.length; i++) sum += h[i] * ((i % 251) + 1);
    return sum;
  }

  /** Test hook: preview frames drawn since boot. */
  previewFrames(): number {
    return this.framesDrawn;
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
    for (const l of [...this.statusListeners]) l();
  }

  // ------------------------------------------------------------ scene sync and the loop

  private readonly onStore = (): void => {
    const next = getScene();
    if (next === this.scene) return;
    const prev = this.scene;
    this.scene = next;
    if (next.terrain !== prev.terrain && this.sync.sync(next.terrain)) {
      // A rebuild mid-stroke (say, undo pressed while dragging) keeps the dabs drawn so far.
      this.stroke?.replayOnto(this.sync.heights);
      this.stroke?.takeDirty();
      this.renderer.setHeightmap(this.sync.heights);
      this.hoverDirty = true;
    }
    // A new view (wheel zoom, arrow keys, reset) moves the terrain under a resting pointer.
    if (next.camera !== prev.camera) this.hoverDirty = true;
    this.renderer.setScene(next);
    this.dirty = true;
    // Editing anything leaves a running or finished render and returns to the preview.
    if (this.status.phase !== 'idle') this.backToEdit();
  };

  private readonly frame = (): void => {
    this.raf = requestAnimationFrame(this.frame);
    if (this.framesDrawn > 0 && !this.firstFrameReported) {
      this.firstFrameReported = true;
      this.hooks.onFirstFrame?.();
    }
    this.applyPendingCamera();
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
    const now = performance.now();
    if (this.dirty) {
      this.dirty = false;
      this.renderer.resize();
      this.renderer.renderPreview();
      this.framesDrawn++;
      this.lastDrawAt = now;
      this.settled = this.previewScale >= 1;
    } else if (!this.settled && this.pointers.size === 0 && now - this.lastDrawAt >= SETTLE_MS) {
      // Interaction runs at the preview scale; the still frame sharpens to full resolution.
      this.settled = true;
      this.renderer.renderPreview({ scale: 1 });
    }
  };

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

  private pick(clientX: number, clientY: number): TerrainHit | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
    // The preview widens its field of view so the final frame fits inside the canvas; pick through the same lens.
    const fovScale = this.renderer.getFrameFit().fovScale;
    const ray = screenRay(cameraBasis(this.scene.camera), ndcX, ndcY, rect.width / rect.height, fovScale);
    return pickTerrain(this.sync.heights, ray.origin, ray.dir);
  }

  private sculpting(): boolean {
    return this.tool !== 'orbit' && !this.viewOnly && this.status.phase === 'idle';
  }

  private updateBrushCursor(): void {
    this.hoverDirty = false;
    let next: Cursor | null = null;
    if (this.sculpting() && this.hover && !this.orbitDrag && this.pinchSpread === 0) {
      const hit = this.pick(this.hover.x, this.hover.y);
      if (hit) {
        const { radius } = quantizeBrush(this.brushRadius, this.brushStrength);
        next = { u: hit.u, v: hit.v, radius, mode: this.tool as BrushMode };
      }
    }
    this.setCursor(next);
  }

  private setCursor(next: Cursor | null): void {
    const c = this.cursor;
    const same =
      c === next ||
      (c !== null && next !== null && c.u === next.u && c.v === next.v && c.radius === next.radius && c.mode === next.mode);
    if (same) return;
    this.cursor = next;
    this.renderer.setBrushCursor(next);
    this.dirty = true;
  }

  private updateCanvasCursor(): void {
    this.canvas.style.cursor = this.orbitDrag ? 'grabbing' : this.tool !== 'orbit' && !this.viewOnly ? 'crosshair' : 'grab';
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

  private releasePointers(): void {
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
