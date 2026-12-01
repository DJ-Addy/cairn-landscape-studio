/**
 * CairnRenderer: the WebGL2 heightfield ray marcher behind the live preview and the
 * progressive final render. See docs/architecture.md for the contract.
 */
import {
  FINAL_RENDER_HEIGHT,
  FINAL_RENDER_SAMPLES,
  FINAL_RENDER_WIDTH,
  HEIGHT_SCALE,
  HEIGHTMAP_SIZE,
} from '../scene/constants';
import { frameFit, type FrameFit } from '../scene/math';
import type { DirtyRect, Scene } from '../scene/types';
import { FinalJob, type JobHost, type RenderJob, type RenderProgress } from './finalJob';
import { checkProgram, checkShader, createProgram, createShader, createTarget, deleteTarget, flipRows, Program, toHalf, type Target } from './gl';
import { NOISE_SIZE, noiseTexels } from './noise';
import {
  blocksFragmentSource,
  compositeFragmentSource,
  FINAL_QUALITY,
  fullscreenVertexSource,
  OBJECT_QUERIES,
  PREVIEW_QUALITY,
  sceneFragmentSource,
  type Quality,
} from './shaders';
import { seatObjects } from './objectUniforms';
import { applyBrushUniforms, applySceneUniforms, buildSceneUniforms, type BrushCursor, type SceneUniforms } from './uniforms';

export type { RenderJob, RenderProgress, RenderResult } from './finalJob';
export type { BrushCursor, CursorMode } from './uniforms';
export type { FrameFit } from '../scene/math';

export interface FinalRenderOptions {
  width?: number;
  height?: number;
  samples?: number;
  onProgress?: (p: RenderProgress) => void;
  /**
   * Render-test only: when the job completes, read the float accumulation target back once and
   * report how many values are not finite in RenderResult.nonFinite (objects spec R4.10).
   */
  checkFinite?: boolean;
  /**
   * Cairn extension: time budget for the whole job, in active render time (time while the page
   * is hidden does not count; see FinalJob). Refinement samples that would not fit are dropped.
   * Defaults to 18 s (the PRD allows 20 s for 1280 x 720).
   */
  timeBudgetMs?: number;
}

export type RendererMode = 'preview' | 'rendering' | 'result';

/** A gallery still's pixels (sample-gallery spec): renderStill, or readStill once the GPU is done. */
export type StillResult =
  /** Top-down, display-ready sRGB RGBA rows. */
  | { status: 'ok'; width: number; height: number; pixels: Uint8ClampedArray }
  /**
   * Try again later: a render job exists, the mode is not 'preview', the context is lost, or the
   * objects program this scene needs has not finished compiling in the background yet.
   */
  | { status: 'busy' }
  /** Disposed, or the upload, draw or readback threw. */
  | { status: 'failed' };

/** Stills are clamped to this size range on each side. */
const STILL_MIN = 16;
const STILL_MAX = 1024;

/** Default fraction of device pixels the preview renders at. */
export const DEFAULT_PREVIEW_SCALE = 0.75;
/** Cap on preview pixels so high-DPI screens keep their frame rate. */
const MAX_PREVIEW_PIXELS = 1_150_000;
/**
 * The cap while the objects program draws: the worst case (12 of the largest chrome and glass
 * objects) costs about 34 ms per million pixels on the integrated AMD GPU, so a large or high-DPI
 * window capped at 1.15 M pixels fell to 36.7 ms a frame. 0.75 M keeps it near the 25 ms it
 * takes at 1440 x 900 at the default scale, inside the 33 ms budget.
 */
const MAX_PREVIEW_PIXELS_OBJECTS = 750_000;
const DEFAULT_TIME_BUDGET_MS = 18_000;
/** Aspect of the final render, which the preview frames for (see frameFit). */
const FINAL_ASPECT = FINAL_RENDER_WIDTH / FINAL_RENDER_HEIGHT;
/** Backdrop behind a letterboxed render (display-referred sRGB). */
const BACKDROP: [number, number, number] = [0.063, 0.066, 0.075];

const CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: false,
  antialias: false,
  depth: false,
  stencil: false,
  premultipliedAlpha: false,
  preserveDrawingBuffer: false,
  powerPreference: 'high-performance',
};

interface ParallelCompileExt {
  COMPLETION_STATUS_KHR: GLenum;
}

interface TimerQueryExt {
  TIME_ELAPSED_EXT: GLenum;
  GPU_DISJOINT_EXT: GLenum;
}

interface PendingProgram {
  vs: WebGLShader;
  fs: WebGLShader;
  program: WebGLProgram;
}

/**
 * The four scene programs, all from one source (sceneFragmentSource): preview and final, each
 * plain (#define OBJECTS 0, a scene without objects) and with objects. The plain preview is
 * compiled at start-up; the others compile in the background after the first frame (or, without
 * KHR_parallel_shader_compile, blocking the first time they are needed).
 */
type LazyProgram = 'final' | 'previewObjects' | 'finalObjects';

interface Gpu {
  vao: WebGLVertexArrayObject;
  fullscreenVs: WebGLShader;
  preview: Program;
  composite: Program;
  blocks: Program;
  final: Program | null;
  finalPending: PendingProgram | null;
  previewObjects: Program | null;
  previewObjectsPending: PendingProgram | null;
  finalObjects: Program | null;
  finalObjectsPending: PendingProgram | null;
  /** Programs whose compile or link failed: the renderer draws without objects instead. */
  failed: Set<LazyProgram>;
  heightTex: WebGLTexture;
  noiseTex: WebGLTexture;
  heightFormat: 'r32f' | 'r16f';
  accumFormat: GLenum;
  parallel: ParallelCompileExt | null;
  timer: TimerQueryExt | null;
  previewTarget: Target | null;
  /** The gallery stills' own heightmap texture, RGBA8 target and readback buffer, created on first use. */
  stillHeightTex: WebGLTexture | null;
  stillTarget: Target | null;
  stillBuffer: WebGLBuffer | null;
}

export class CairnRenderer {
  /** True when this browser can create a WebGL2 context. */
  static isSupported(): boolean {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2');
      if (!gl) return false;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    } catch {
      return false;
    }
  }

  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private gpu: Gpu | null = null;
  private _mode: RendererMode = 'preview';
  private scene: Scene | null = null;
  private uniforms: SceneUniforms | null = null;
  private uniformsVersion = 0;
  /** The uniforms version each preview program last received. */
  private programVersions = new WeakMap<Program, number>();
  /** The scene has objects and the latest preview frame was drawn without them. */
  private objectsWaiting = false;
  /** The Objects page has been opened: compile both objects programs first (warmPrograms). */
  private objectsWanted = false;
  private heights: Float32Array | null = null;
  private maxHeight = HEIGHT_SCALE;
  private halfStaging: Uint16Array | null = null;
  private brush: BrushCursor | null = null;
  private previewScale = DEFAULT_PREVIEW_SCALE;
  private job: FinalJob | null = null;
  private previewMs = 0;
  private lastPreviewAt = 0;
  private timerQuery: WebGLQuery | null = null;
  private framesDrawn = 0;
  private disposed = false;
  /** The gallery still whose readback is in flight (startStill, readStill). */
  private stillRead: { gpu: Gpu; fence: WebGLSync; width: number; height: number } | null = null;

  get mode(): RendererMode {
    return this._mode;
  }

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', CONTEXT_ATTRIBUTES);
    if (!gl) {
      throw new Error(
        'Cairn needs WebGL2, which this browser or device does not offer. Try a current version of Chrome, Edge, Firefox or Safari, and check that hardware acceleration is on.',
      );
    }
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
    this.gpu = this.createGpu();
    this.resize();
  }

  // ------------------------------------------------------------------ inputs

  setHeightmap(h: Float32Array): void {
    this.heights = h;
    this.maxHeight = heightBound(h);
    this.seatObjects();
    const gpu = this.gpu;
    if (!gpu || this.gl.isContextLost()) return;
    this.uploadHeights(gpu.heightTex, gpu.heightFormat, h, { x0: 0, y0: 0, x1: HEIGHTMAP_SIZE, y1: HEIGHTMAP_SIZE });
  }

  updateHeightmap(h: Float32Array, rect: DirtyRect): void {
    this.heights = h;
    this.maxHeight = heightBound(h);
    this.seatObjects();
    const gpu = this.gpu;
    if (!gpu || this.gl.isContextLost()) return;
    const r = {
      x0: Math.max(0, Math.floor(rect.x0)),
      y0: Math.max(0, Math.floor(rect.y0)),
      x1: Math.min(HEIGHTMAP_SIZE, Math.ceil(rect.x1)),
      y1: Math.min(HEIGHTMAP_SIZE, Math.ceil(rect.y1)),
    };
    if (r.x1 <= r.x0 || r.y1 <= r.y0) return;
    this.uploadHeights(gpu.heightTex, gpu.heightFormat, h, r);
  }

  setScene(scene: Scene): void {
    if (scene === this.scene) return;
    this.scene = scene;
    this.uniforms = buildSceneUniforms(scene);
    this.uniformsVersion++;
    this.seatObjects();
  }

  /**
   * Seats the scene's objects on the live heights (their base heights in uObj), in a new
   * uniforms object, so a final render that is running keeps the ones it froze. Nothing to do
   * for a scene without objects.
   */
  private seatObjects(): void {
    const u = this.uniforms;
    if (!u || u.objCount === 0 || !this.heights) return;
    this.uniforms = { ...u, obj: seatObjects(u.obj, u.objCount, this.heights) };
    this.uniformsVersion++;
  }

  /** The ring on the ground in the live preview (never in the final render): a brush, or the selected object ('select'). */
  setBrushCursor(c: BrushCursor | null): void {
    this.brush = c ? { u: c.u, v: c.v, radius: c.radius, mode: c.mode, y: c.y } : null;
  }

  setPreviewScale(scale: number): void {
    const s = Number.isFinite(scale) ? scale : DEFAULT_PREVIEW_SCALE;
    this.previewScale = Math.min(Math.max(s, 0.25), 1);
  }

  /** Matches the canvas backing store to its CSS size × devicePixelRatio. */
  resize(): void {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (this._mode !== 'preview' && this.job) this.present(this.job);
  }

  getStats(): { previewMs: number } {
    return { previewMs: this.previewMs };
  }

  /**
   * Where the final render's frame (FINAL_RENDER_WIDTH x FINAL_RENDER_HEIGHT) sits on the canvas,
   * in CSS pixels relative to the canvas element. The preview is always drawn so that this rect
   * shows exactly what the final render will show (its fovScale), and the render and result
   * views occupy exactly this rect, so pressing Render keeps the framing in place.
   */
  getFrameFit(): FrameFit {
    return frameFit(this.canvas.clientWidth, this.canvas.clientHeight, FINAL_ASPECT);
  }

  // ------------------------------------------------------------------ preview

  /**
   * Draws one preview frame. `opts.scale` overrides the preview scale for this frame only (the
   * app draws a full-resolution still once the view stops moving). Such frames are not timed,
   * so getStats() keeps reporting the cost of the interactive frames.
   */
  renderPreview(opts?: { scale?: number }): void {
    const gpu = this.gpu;
    const gl = this.gl;
    if (this._mode !== 'preview' || !gpu || this.disposed || gl.isContextLost()) return;
    const override = opts?.scale !== undefined && Number.isFinite(opts.scale);
    if (!override) this.collectTiming(gpu);

    const cw = this.canvas.width;
    const ch = this.canvas.height;
    if (!this.uniforms) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, cw, ch);
      gl.clearColor(BACKDROP[0], BACKDROP[1], BACKDROP[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }

    // The objects program once it is linked (never for the very first frame, so the lit terrain
    // comes up without waiting for object code); until then the plain one, and objectsPending().
    // An objects program that failed to build never comes: the frame without objects is final,
    // so nothing is pending (or the engine would redraw it every frame for ever).
    const wantObjects = this.uniforms.objCount > 0;
    let p = gpu.preview;
    if (wantObjects && this.framesDrawn > 0) p = this.sceneProgram(gpu, PREVIEW_QUALITY, true) ?? p;
    this.objectsWaiting = wantObjects && p === gpu.preview && !gpu.failed.has('previewObjects');

    let scale = override ? Math.min(Math.max(opts!.scale!, 0.25), 1) : this.previewScale;
    const pixels = cw * ch * scale * scale;
    const cap = p === gpu.preview ? MAX_PREVIEW_PIXELS : MAX_PREVIEW_PIXELS_OBJECTS;
    if (pixels > cap) scale *= Math.sqrt(cap / pixels);
    const pw = Math.max(1, Math.round(cw * scale));
    const ph = Math.max(1, Math.round(ch * scale));
    let target = gpu.previewTarget;
    if (!target || target.width !== pw || target.height !== ph) {
      deleteTarget(gl, target);
      target = gpu.previewTarget = createTarget(gl, pw, ph, gl.RGBA8, gl.LINEAR);
    }
    p.use();
    if (this.programVersions.get(p) !== this.uniformsVersion) {
      applySceneUniforms(p, this.uniforms);
      this.programVersions.set(p, this.uniformsVersion);
    }
    applyBrushUniforms(p, this.brush);
    // Widen the camera so the final render's frame rect inside the canvas shows exactly the
    // final image (frameFit); the area around it shows more of the same view.
    gl.uniform1f(p.loc('uTanHalfFov'), this.uniforms.tanHalfFov * frameFit(cw, ch, FINAL_ASPECT).fovScale);
    gl.uniform1f(p.loc('uMaxHeight'), this.maxHeight);
    gl.uniform2f(p.loc('uImageSize'), pw, ph);
    gl.uniform1f(p.loc('uPixelScale'), 1);
    gl.uniform2f(p.loc('uJitter'), 0.5, 0.5);
    gl.uniform1f(p.loc('uSeed'), 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gpu.heightTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gpu.noiseTex);
    gl.bindVertexArray(gpu.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, pw, ph);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);

    const timing = gpu.timer && !this.timerQuery && !override ? gl.createQuery() : null;
    if (timing && gpu.timer) gl.beginQuery(gpu.timer.TIME_ELAPSED_EXT, timing);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (timing && gpu.timer) {
      gl.endQuery(gpu.timer.TIME_ELAPSED_EXT);
      this.timerQuery = timing;
    }

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, pw, ph, 0, 0, cw, ch, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.framesDrawn++;
    this.warmPrograms(gpu);
  }

  /**
   * True while any scene program is still compiling in the background (it also keeps the queue
   * of background compiles moving). Render-test waits for it before a benchmark, so the frame
   * times are not measured against a compile running on the same GPU process.
   */
  compilesPending(): boolean {
    const gpu = this.gpu;
    if (!gpu || this.gl.isContextLost()) return false;
    this.warmPrograms(gpu);
    const gl = this.gl;
    const pending = [gpu.finalPending, gpu.previewObjectsPending, gpu.finalObjectsPending];
    if (!gpu.parallel) return false;
    return pending.some((p) => !!p && !gl.getProgramParameter(p.program, gpu.parallel!.COMPLETION_STATUS_KHR));
  }

  /**
   * True while the scene has objects but the latest preview frame was drawn without them (the
   * objects program is still compiling). Render-test and the e2e checks wait on it.
   */
  objectsPending(): boolean {
    return this.objectsWaiting && !!this.uniforms && this.uniforms.objCount > 0;
  }

  /**
   * Non-blocking: true when objects are pending and the objects preview program can now draw
   * them (or has failed: the next frame finds that out, draws without them and clears
   * objectsPending, so this is true once, not every frame), so the caller should draw a preview
   * frame. Also keeps the background compiles moving.
   */
  pollObjects(): boolean {
    const gpu = this.gpu;
    if (!gpu || !this.objectsPending() || this.gl.isContextLost()) return false;
    this.warmPrograms(gpu);
    if (gpu.previewObjects || gpu.failed.has('previewObjects')) return true;
    const pending = gpu.previewObjectsPending;
    if (!pending) return false;
    return !gpu.parallel || !!this.gl.getProgramParameter(pending.program, gpu.parallel.COMPLETION_STATUS_KHR);
  }

  // ------------------------------------------------------------------ stills

  /**
   * Draws one still of `scene` over `heights` into an offscreen width x height RGBA8 target with
   * the preview-quality scene program renderPreview would use for that scene (the same shader
   * source as every frame; one centred sample; fovScale 1, so it frames exactly what a final
   * render of that scene frames; no brush ring), and queues an asynchronous readback of it
   * (a pixel-pack buffer and a fence), so the main thread never waits for the GPU; collect the
   * pixels with readStill in a later task (sample-gallery spec, the gallery's thumbnails).
   *
   * It uses its own height texture, target and buffer (created on first use, kept in Gpu,
   * deleted with it), never draws to the canvas, and leaves the live heightmap texture, scene
   * and uniforms alone: it only marks the program's uniforms stale, so the next preview frame
   * uploads the live ones again. A scene with objects waits ('busy') for the objects preview
   * program that the background queue (warmPrograms) compiles, and never starts that compile
   * itself, so the order that protects a render pressed soon after load is unchanged. Without
   * the parallel compile extension it draws such a scene without its objects unless that
   * program is linked. Width and height are clamped to [16, 1024]. A still started while
   * another is in flight replaces it.
   */
  startStill(scene: Scene, heights: Float32Array, width: number, height: number): 'started' | 'busy' | 'failed' {
    if (this.disposed) return 'failed';
    const gpu = this.gpu;
    const gl = this.gl;
    if (!gpu || gl.isContextLost() || this.job || this._mode !== 'preview') return 'busy';
    const p = scene.objects.length > 0 ? this.stillObjectsProgram(gpu) : gpu.preview;
    if (!p) return 'busy';
    const size = (v: number) => Math.min(Math.max(Math.round(Number.isFinite(v) ? v : STILL_MIN), STILL_MIN), STILL_MAX);
    const w = size(width);
    const h = size(height);
    this.dropStill();
    try {
      this.drawStill(gpu, p, scene, heights, w, h);
      const buffer = gpu.stillBuffer ?? (gpu.stillBuffer = gl.createBuffer());
      if (!buffer) throw new Error('Could not create the still readback buffer');
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, w * h * 4, gl.STREAM_READ);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!fence) throw new Error('Could not create the still fence');
      gl.flush();
      this.stillRead = { gpu, fence, width: w, height: h };
      return 'started';
    } catch (err) {
      console.warn('[cairn] still failed', err);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return 'failed';
    }
  }

  /**
   * The pixels of the still startStill queued: 'pending' until the GPU has finished it (ask
   * again in a later task), 'busy' when there is none to read or the context was lost meanwhile
   * (start it again), 'failed' when the readback threw.
   */
  readStill(): StillResult | { status: 'pending' } {
    const r = this.stillRead;
    const gl = this.gl;
    if (!r || r.gpu !== this.gpu || this.disposed || gl.isContextLost()) {
      this.stillRead = null;
      return { status: 'busy' };
    }
    const state = gl.clientWaitSync(r.fence, 0, 0);
    if (state === gl.TIMEOUT_EXPIRED) return { status: 'pending' };
    this.dropStill();
    if (state === gl.WAIT_FAILED) return { status: 'failed' };
    return this.collectStill(r);
  }

  /**
   * startStill and its readback in one call, waiting for the GPU (render-test.html#still=, which
   * also times the two steps the app takes separately).
   */
  renderStill(scene: Scene, heights: Float32Array, width: number, height: number): StillResult {
    const started = this.startStill(scene, heights, width, height);
    if (started !== 'started') return { status: started };
    const r = this.stillRead!;
    // Reading the buffer now makes the GPU finish the still first.
    this.dropStill();
    return this.collectStill(r);
  }

  private collectStill(r: { gpu: Gpu; width: number; height: number }): StillResult {
    const gl = this.gl;
    try {
      const raw = new Uint8Array(r.width * r.height * 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, r.gpu.stillBuffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, raw);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      if (gl.isContextLost()) return { status: 'busy' };
      return { status: 'ok', width: r.width, height: r.height, pixels: flipRows(raw, r.width, r.height) };
    } catch (err) {
      console.warn('[cairn] still readback failed', err);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      return { status: 'failed' };
    }
  }

  /** Forgets a still in flight (its fence); the buffer stays for the next one. */
  private dropStill(): void {
    const r = this.stillRead;
    this.stillRead = null;
    if (r && r.gpu === this.gpu && !this.gl.isContextLost()) this.gl.deleteSync(r.fence);
  }

  private drawStill(gpu: Gpu, p: Program, scene: Scene, heights: Float32Array, w: number, h: number): void {
    const gl = this.gl;
    const tex = gpu.stillHeightTex ?? (gpu.stillHeightTex = this.createHeightTexture(gpu.heightFormat));
    this.uploadHeights(tex, gpu.heightFormat, heights, { x0: 0, y0: 0, x1: HEIGHTMAP_SIZE, y1: HEIGHTMAP_SIZE });
    let target = gpu.stillTarget;
    if (!target || target.width !== w || target.height !== h) {
      deleteTarget(gl, target);
      gpu.stillTarget = null;
      target = gpu.stillTarget = createTarget(gl, w, h, gl.RGBA8, gl.NEAREST);
    }
    let u = buildSceneUniforms(scene);
    if (u.objCount > 0) u = { ...u, obj: seatObjects(u.obj, u.objCount, heights) };
    p.use();
    applySceneUniforms(p, u);
    // The live uniforms go back on with the next preview frame.
    this.programVersions.delete(p);
    applyBrushUniforms(p, null);
    gl.uniform1f(p.loc('uTanHalfFov'), u.tanHalfFov);
    gl.uniform1f(p.loc('uMaxHeight'), heightBound(heights));
    gl.uniform2f(p.loc('uImageSize'), w, h);
    gl.uniform1f(p.loc('uPixelScale'), 1);
    gl.uniform2f(p.loc('uJitter'), 0.5, 0.5);
    gl.uniform1f(p.loc('uSeed'), 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gpu.noiseTex);
    gl.bindVertexArray(gpu.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // The live heightmap goes back on unit 0 (renderPreview binds it anyway).
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gpu.heightTex);
  }

  /**
   * The objects preview program for a still, or null while it is not ready. Never starts a
   * compile out of turn: it moves the background queue along (warmPrograms owns the order, and
   * an app at rest draws no preview frames to move it), then finishes the link of one that has
   * completed.
   */
  private stillObjectsProgram(gpu: Gpu): Program | null {
    if (gpu.previewObjects) return gpu.previewObjects;
    if (gpu.failed.has('previewObjects')) return gpu.preview;
    this.warmPrograms(gpu);
    const pending = gpu.previewObjectsPending;
    if (!gpu.parallel) return pending ? this.sceneProgram(gpu, PREVIEW_QUALITY, true) : gpu.preview;
    if (!pending || !this.gl.getProgramParameter(pending.program, gpu.parallel.COMPLETION_STATUS_KHR)) return null;
    return this.sceneProgram(gpu, PREVIEW_QUALITY, true);
  }

  // ------------------------------------------------------------------ final render

  startFinalRender(opts: FinalRenderOptions = {}): RenderJob {
    if (this.job) this.endJob(false);
    this._mode = 'preview';
    const gpu = this.gpu;
    const gl = this.gl;
    const maxSize = gpu ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : 4096;
    const size = (v: number | undefined, fallback: number) =>
      Math.min(Math.max(Math.round(Number.isFinite(v) ? (v as number) : fallback), 16), Math.min(maxSize, 8192));
    const width = size(opts.width, FINAL_RENDER_WIDTH);
    const height = size(opts.height, FINAL_RENDER_HEIGHT);
    const samples = Math.min(Math.max(Math.round(opts.samples ?? FINAL_RENDER_SAMPLES), 1), 256);
    const timeBudgetMs = Math.max(1000, opts.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS);

    if (!gpu || !this.uniforms || !this.heights || this.disposed || gl.isContextLost()) {
      opts.onProgress?.({ stage: 'cancelled', progress: 0, samples: 0, targetSamples: samples, elapsedMs: 0 });
      return { done: Promise.resolve(null), cancel: () => {} };
    }

    let job: FinalJob;
    try {
      // The program follows the frozen scene: with objects, the objects final program.
      const objects = this.uniforms.objCount > 0;
      this.startSceneCompile(gpu, FINAL_QUALITY, objects);
      // Still compiling (a first render with objects on a cold shader cache): the job shows the
      // frozen preview frame in the render's frame until it can start, so draw one now without
      // the brush or selection ring (the caller has cleared it).
      if (gpu.parallel && !this.sceneProgram(gpu, FINAL_QUALITY, objects)) this.renderPreview();
      job = new FinalJob(this.jobHost(gpu, objects), new Float32Array(this.heights), this.uniforms, this.maxHeight, {
        width,
        height,
        samples,
        timeBudgetMs,
        onProgress: opts.onProgress,
        checkFinite: opts.checkFinite,
      });
    } catch (err) {
      console.error('[cairn] could not start the final render', err);
      opts.onProgress?.({ stage: 'cancelled', progress: 0, samples: 0, targetSamples: samples, elapsedMs: 0 });
      return { done: Promise.resolve(null), cancel: () => {} };
    }
    this._mode = 'rendering';
    this.job = job;
    this.present(job);
    return { done: job.done, cancel: () => this.cancelJob(job) };
  }

  /** Leaves the render view (cancelling a running render) and redraws the preview. */
  showPreview(): void {
    if (this.job) this.endJob(false);
    this._mode = 'preview';
    this.renderPreview();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.job) this.endJob(this.gl.isContextLost());
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored, false);
    if (this.gpu && !this.gl.isContextLost()) this.deleteGpu(this.gpu);
    this.gpu = null;
    this._mode = 'preview';
  }

  // ------------------------------------------------------------------ internals

  private cancelJob(job: FinalJob): void {
    if (this.job !== job) {
      job.abort();
      return;
    }
    this.showPreview();
  }

  private endJob(contextLost: boolean): void {
    const job = this.job;
    this.job = null;
    if (job) job.dispose(contextLost);
  }

  private jobHost(gpu: Gpu, objects: boolean): JobHost {
    const gl = this.gl;
    return {
      gl,
      finalProgram: () => this.sceneProgram(gpu, FINAL_QUALITY, objects),
      blocksProgram: gpu.blocks,
      compositeProgram: gpu.composite,
      vao: gpu.vao,
      noiseTex: gpu.noiseTex,
      accumFormat: gpu.accumFormat,
      createHeightTexture: (h) => {
        const tex = this.createHeightTexture(gpu.heightFormat);
        this.uploadHeights(tex, gpu.heightFormat, h, { x0: 0, y0: 0, x1: HEIGHTMAP_SIZE, y1: HEIGHTMAP_SIZE });
        return tex;
      },
      present: (job) => this.present(job),
      finished: (job, result) => {
        if (this.job !== job) return;
        if (result) {
          this._mode = 'result';
          this.present(job);
        } else {
          // Cancelled or lost: back to the live preview.
          this.job = null;
          job.dispose(gl.isContextLost());
          this._mode = 'preview';
          this.renderPreview();
        }
      },
    };
  }

  /**
   * The scene program for a quality and an OBJECTS value once it is linked; null while a parallel
   * compile is still running (the caller draws without it, or waits). Without the parallel
   * extension it compiles, blocking, the first time it is asked for. The plain final program
   * throws on a compile or link failure (FinalJob gives up cleanly); an objects program that
   * fails is logged (checkShader) and stands in for by the plain program of its mode, so the
   * studio keeps drawing, without objects.
   */
  private sceneProgram(gpu: Gpu, q: Quality, objects: boolean): Program | null {
    if (!q.final && !objects) return gpu.preview;
    const key = lazyKey(q, objects);
    const ready = gpu[key];
    if (ready) return ready;
    if (gpu.failed.has(key)) return q.final ? this.sceneProgram(gpu, q, false) : gpu.preview;
    const gl = this.gl;
    const pending = this.startSceneCompile(gpu, q, objects);
    if (gpu.parallel && !gl.getProgramParameter(pending.program, gpu.parallel.COMPLETION_STATUS_KHR)) return null;
    const label = programLabel(q, objects);
    try {
      checkShader(gl, pending.fs, sceneFragmentSource(q, objects), label);
      checkProgram(gl, pending.program, label);
    } catch (err) {
      if (!objects) throw err;
      gpu.failed.add(key);
      gl.deleteProgram(pending.program);
      gl.deleteShader(pending.fs);
      gpu[pendingKey(key)] = null;
      return q.final ? this.sceneProgram(gpu, q, false) : gpu.preview;
    }
    gl.deleteShader(pending.fs);
    const program = this.setupSceneProgram(new Program(gl, pending.program), q);
    gpu[key] = program;
    gpu[pendingKey(key)] = null;
    return program;
  }

  /** Starts compiling a lazily built scene program (non-blocking with the parallel extension); returns the pending one. */
  private startSceneCompile(gpu: Gpu, q: Quality, objects: boolean): PendingProgram {
    const key = lazyKey(q, objects);
    const existing = gpu[pendingKey(key)];
    if (existing) return existing;
    const gl = this.gl;
    const label = programLabel(q, objects);
    const fs = createShader(gl, gl.FRAGMENT_SHADER, sceneFragmentSource(q, objects), label, false);
    const program = createProgram(gl, gpu.fullscreenVs, fs, label, false);
    const pending = { vs: gpu.fullscreenVs, fs, program };
    gpu[pendingKey(key)] = pending;
    return pending;
  }

  /**
   * Background compiles after the first frame (parallel extension only). The driver compiles
   * programs side by side (integrated AMD GPU, ANGLE D3D11, Nov 29: the two objects programs
   * together took 7.1-7.6 s and 7.1-8.2 s, against 6.3-6.5 s and 12.5-12.8 s one after the other),
   * but compiles running alongside a final render slow it down (started all at once after the
   * first frame, the default render pressed 2 s after load took 5.5-11.8 s instead of 4.2-4.4 s).
   * So:
   * - while the scene has objects, or the Objects page has been opened (prepareObjects), both
   *   objects programs compile together, and the plain final after them;
   * - otherwise (the judge path) the plain final compiles alone first, then the objects preview
   *   and the objects final, one at a time.
   */
  private warmPrograms(gpu: Gpu): void {
    if (!gpu.parallel || this.framesDrawn < 1) return;
    const gl = this.gl;
    const busy = (p: PendingProgram | null) => !!p && !gl.getProgramParameter(p.program, gpu.parallel!.COMPLETION_STATUS_KHR);
    const need = (key: LazyProgram) => !gpu[key] && !gpu[pendingKey(key)] && !gpu.failed.has(key);
    if (this.objectsWanted || (!!this.uniforms && this.uniforms.objCount > 0)) {
      if (need('previewObjects')) this.startSceneCompile(gpu, PREVIEW_QUALITY, true);
      if (need('finalObjects')) this.startSceneCompile(gpu, FINAL_QUALITY, true);
      if (!busy(gpu.previewObjectsPending) && !busy(gpu.finalObjectsPending) && need('final')) {
        this.startSceneCompile(gpu, FINAL_QUALITY, false);
      }
      return;
    }
    if (need('final')) this.startSceneCompile(gpu, FINAL_QUALITY, false);
    if (busy(gpu.finalPending)) return;
    if (need('previewObjects')) this.startSceneCompile(gpu, PREVIEW_QUALITY, true);
    else if (!busy(gpu.previewObjectsPending) && need('finalObjects')) this.startSceneCompile(gpu, FINAL_QUALITY, true);
  }

  /**
   * The Objects page is open: objects are about to be added, so start both objects programs now
   * (from the next preview frame on) instead of after the plain final program.
   */
  prepareObjects(): void {
    this.objectsWanted = true;
    if (this.gpu && !this.gl.isContextLost()) this.warmPrograms(this.gpu);
  }

  private setupSceneProgram(p: Program, q: Quality): Program {
    const gl = this.gl;
    p.use();
    gl.uniform1i(p.loc('uHeight'), 0);
    gl.uniform1i(p.loc('uNoise'), 1);
    gl.uniform4i(p.loc('uSteps'), q.maxSteps, q.shadowSteps, q.reflSteps, q.waterShadowSteps);
    gl.uniform4i(p.loc('uOctaves'), q.cloudOctaves, q.bumpOctaves, 3, 4);
    gl.uniform2i(p.loc('uTaps'), q.aoTaps, q.refineSteps);
    gl.uniform1i(p.loc('uSlots'), 2);
    // Objects programs only (a null location is ignored): per-candidate trace, shadow and glass
    // far-side budgets, and the object queries per pixel (renderScene's query loop).
    gl.uniform4i(p.loc('uObjSteps'), q.objSteps, q.objShadowSteps, q.glassSteps, OBJECT_QUERIES);
    return p;
  }

  /**
   * Draws a job's image letterboxed on the canvas, with the scan line while passes run. The image
   * fills the frame rect (frameFit) with no margin: the same rect the preview frames, so the
   * render resolves exactly over the view the user composed.
   */
  private present(job: FinalJob): void {
    const gpu = this.gpu;
    const gl = this.gl;
    if (!gpu || !job.accum || gl.isContextLost()) return;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, cw, ch);
    gl.clearColor(BACKDROP[0], BACKDROP[1], BACKDROP[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const fit = frameFit(cw, ch, job.width / job.height);
    const vw = Math.max(1, Math.round(fit.w));
    const vh = Math.max(1, Math.round(fit.h));
    const vx = Math.round((cw - vw) / 2);
    const vy = Math.round((ch - vh) / 2);
    const still = gpu.previewTarget;
    if (job.stage === 'preparing' && still) {
      // Waiting for the program: the frozen preview's frame rect, which shows exactly the view
      // the render will draw (frameFit), where the render will resolve. Never a black frame.
      const kx = still.width / cw;
      const ky = still.height / ch;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, still.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.blitFramebuffer(
        Math.round(vx * kx),
        Math.round(vy * ky),
        Math.round((vx + vw) * kx),
        Math.round((vy + vh) * ky),
        vx,
        vy,
        vx + vw,
        vy + vh,
        gl.COLOR_BUFFER_BIT,
        gl.LINEAR,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return;
    }
    gl.viewport(vx, vy, vw, vh);

    const p = gpu.composite;
    p.use();
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, job.accum.tex);
    gl.uniform1i(p.loc('uImage'), 3);
    gl.uniform3f(p.loc('uBackdrop'), BACKDROP[0], BACKDROP[1], BACKDROP[2]);
    gl.uniform1f(p.loc('uSweep'), job.sweep >= 0 ? 1 - job.sweep : -1);
    gl.uniform1f(p.loc('uSweepGlow'), job.sweep >= 0 ? 1 : 0);
    gl.uniform2f(p.loc('uViewSize'), vw, vh);
    gl.uniform1f(p.loc('uOpaque'), 0);
    gl.bindVertexArray(gpu.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private collectTiming(gpu: Gpu): void {
    const gl = this.gl;
    const now = performance.now();
    if (gpu.timer && this.timerQuery) {
      if (gl.getQueryParameter(this.timerQuery, gl.QUERY_RESULT_AVAILABLE)) {
        const disjoint = gl.getParameter(gpu.timer.GPU_DISJOINT_EXT) as boolean;
        const ns = gl.getQueryParameter(this.timerQuery, gl.QUERY_RESULT) as number;
        if (!disjoint) this.previewMs = this.previewMs ? this.previewMs * 0.8 + (ns / 1e6) * 0.2 : ns / 1e6;
        gl.deleteQuery(this.timerQuery);
        this.timerQuery = null;
      }
    } else if (!gpu.timer && this.lastPreviewAt && now - this.lastPreviewAt < 250) {
      // No GPU timer: the interval between back-to-back preview frames is the next best thing.
      const dt = now - this.lastPreviewAt;
      this.previewMs = this.previewMs ? this.previewMs * 0.8 + dt * 0.2 : dt;
    }
    this.lastPreviewAt = now;
  }

  private createGpu(): Gpu {
    const gl = this.gl;
    const floatLinear = !!gl.getExtension('OES_texture_float_linear');
    const colorFloat = !!gl.getExtension('EXT_color_buffer_float');
    const parallel = gl.getExtension('KHR_parallel_shader_compile') as ParallelCompileExt | null;
    const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerQueryExt | null;

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('Could not create a vertex array (is the WebGL context lost?)');
    const fullscreenVs = createShader(gl, gl.VERTEX_SHADER, fullscreenVertexSource(), 'fullscreen vertex');
    const build = (src: ReturnType<typeof sceneFragmentSource>, label: string) => {
      const fs = createShader(gl, gl.FRAGMENT_SHADER, src, label);
      const prog = createProgram(gl, fullscreenVs, fs, label);
      gl.deleteShader(fs);
      return new Program(gl, prog);
    };
    const preview = this.setupSceneProgram(build(sceneFragmentSource(PREVIEW_QUALITY), 'preview scene'), PREVIEW_QUALITY);
    const composite = build(compositeFragmentSource(), 'composite');
    const blocks = build(blocksFragmentSource(), 'blocks');
    blocks.use();
    gl.uniform1i(blocks.loc('uLow'), 2);

    const noiseTex = gl.createTexture();
    if (!noiseTex) throw new Error('Could not create the noise texture');
    gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, NOISE_SIZE, NOISE_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseTexels());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

    const heightFormat = floatLinear ? 'r32f' : 'r16f';
    const heightTex = this.createHeightTexture(heightFormat);
    if (this.heights) {
      this.uploadHeights(heightTex, heightFormat, this.heights, { x0: 0, y0: 0, x1: HEIGHTMAP_SIZE, y1: HEIGHTMAP_SIZE });
    }

    return {
      vao,
      fullscreenVs,
      preview,
      composite,
      blocks,
      final: null,
      finalPending: null,
      previewObjects: null,
      previewObjectsPending: null,
      finalObjects: null,
      finalObjectsPending: null,
      failed: new Set(),
      heightTex,
      noiseTex,
      heightFormat,
      accumFormat: colorFloat ? gl.RGBA16F : gl.RGBA8,
      parallel,
      timer,
      previewTarget: null,
      stillHeightTex: null,
      stillTarget: null,
      stillBuffer: null,
    };
  }

  private deleteGpu(gpu: Gpu): void {
    const gl = this.gl;
    gpu.preview.dispose();
    gpu.composite.dispose();
    gpu.blocks.dispose();
    for (const key of ['final', 'previewObjects', 'finalObjects'] as const) {
      gpu[key]?.dispose();
      const pending = gpu[pendingKey(key)];
      if (pending) {
        gl.deleteProgram(pending.program);
        gl.deleteShader(pending.fs);
      }
    }
    gl.deleteShader(gpu.fullscreenVs);
    gl.deleteTexture(gpu.heightTex);
    gl.deleteTexture(gpu.noiseTex);
    gl.deleteVertexArray(gpu.vao);
    deleteTarget(gl, gpu.previewTarget);
    this.dropStill();
    if (gpu.stillHeightTex) gl.deleteTexture(gpu.stillHeightTex);
    deleteTarget(gl, gpu.stillTarget);
    if (gpu.stillBuffer) gl.deleteBuffer(gpu.stillBuffer);
    if (this.timerQuery) gl.deleteQuery(this.timerQuery);
    this.timerQuery = null;
  }

  private createHeightTexture(format: 'r32f' | 'r16f'): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) throw new Error('Could not create the heightmap texture');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format === 'r32f' ? gl.R32F : gl.R16F, HEIGHTMAP_SIZE, HEIGHTMAP_SIZE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private uploadHeights(tex: WebGLTexture, format: 'r32f' | 'r16f', h: Float32Array, r: DirtyRect): void {
    const gl = this.gl;
    const N = HEIGHTMAP_SIZE;
    if (h.length < N * N) throw new Error(`Heightmap must have ${N * N} values, got ${h.length}`);
    const w = r.x1 - r.x0;
    const rows = r.y1 - r.y0;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (format === 'r32f') {
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, N);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, r.x0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, r.y0);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x0, r.y0, w, rows, gl.RED, gl.FLOAT, h);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
      return;
    }
    const staging = this.halfStaging ?? (this.halfStaging = new Uint16Array(N * N));
    let k = 0;
    for (let y = r.y0; y < r.y1; y++) {
      const row = y * N;
      for (let x = r.x0; x < r.x1; x++) staging[k++] = toHalf(h[row + x]);
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x0, r.y0, w, rows, gl.RED, gl.HALF_FLOAT, staging, 0);
  }

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    const job = this.job;
    if (job && this._mode === 'result' && job.canRestore) {
      // A finished render stays the result: its pixels live in memory, and the restore shows them again.
      job.contextLost();
    } else {
      if (job) {
        // A render in progress cannot survive: it resolves null and the app returns to the preview.
        this.job = null;
        job.dispose(true);
      }
      this._mode = 'preview';
    }
    this.gpu = null;
    this.timerQuery = null;
  };

  private onContextRestored = (): void => {
    if (this.disposed) return;
    try {
      this.gpu = this.createGpu();
      this.programVersions = new WeakMap();
      this.framesDrawn = 0;
    } catch (err) {
      console.error('[cairn] could not restore the WebGL context', err);
      this.gpu = null;
      return;
    }
    const job = this.job;
    if (this._mode === 'result' && job) {
      try {
        job.restoreImage();
        this.present(job);
        return;
      } catch (err) {
        console.error('[cairn] could not show the finished render again', err);
      }
    }
    if (!job) this._mode = 'preview';
    this.renderPreview();
  };
}

function lazyKey(q: Quality, objects: boolean): LazyProgram {
  return q.final ? (objects ? 'finalObjects' : 'final') : 'previewObjects';
}

function pendingKey(key: LazyProgram): 'finalPending' | 'previewObjectsPending' | 'finalObjectsPending' {
  return key === 'final' ? 'finalPending' : key === 'previewObjects' ? 'previewObjectsPending' : 'finalObjectsPending';
}

function programLabel(q: Quality, objects: boolean): string {
  return `${q.final ? 'final' : 'preview'}${objects ? ' objects' : ''} scene`;
}

/** World-space top of the terrain box: the highest texel plus a hair. */
function heightBound(h: Float32Array): number {
  let max = 0;
  for (let i = 0; i < h.length; i++) {
    const v = h[i];
    if (v > max) max = v;
  }
  return Math.min(max, 1) * HEIGHT_SCALE + 0.002;
}
