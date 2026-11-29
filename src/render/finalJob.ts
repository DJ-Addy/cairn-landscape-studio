/**
 * The progressive final render.
 *
 * Passes, each drawn in tiles in scanline order from the top of the image down:
 *   (preparing  the scene program is still compiling: the frozen preview frame shows meanwhile)
 *   coarse  1/16 linear resolution (16 px blocks)
 *   medium  1/4 (4 px blocks)
 *   full    full resolution, sample 1 (pixel centres)
 *   refine  one jittered sample per pixel per pass, averaged into a float target
 *
 * The job advances itself with requestAnimationFrame. Each frame it draws as many tiles as
 * the GPU absorbed in the previous frame (a fence tells), so frames stay short and the UI
 * stays responsive. Low-resolution passes are paced to a minimum duration so the
 * coarse-to-fine sweep reads on screen even on a fast GPU. Refinement stops early if the
 * time budget would be exceeded.
 *
 * Time is counted as active render time: a hidden tab stops requestAnimationFrame and so the
 * job, and the time the page spends hidden (Page Visibility API) neither uses up the budget nor
 * shows in elapsedMs. A gap between frames longer than MAX_FRAME_GAP_MS counts as that much: a
 * page whose frames are throttled without being reported hidden (a background tab in headless
 * Chrome gets one frame a second) is not rendering. A late frame also halves the per-frame ray
 * budget, so a GPU that falls behind gets short frames again and its time is counted in full.
 *
 * Waiting for the scene program (a first render with objects on a cold shader cache waits for
 * the objects final program) shows as the 'preparing' stage with the clock running. That wait
 * counts in elapsedMs, what the user waited, but not against the time budget: the budget clock
 * starts with the first frame that has a program, so a slow compile never costs samples.
 */
import { applySceneUniforms, type SceneUniforms } from './uniforms';
import { createTarget, deleteTarget, type Program, type Target } from './gl';

export type RenderStage = 'preparing' | 'coarse' | 'medium' | 'full' | 'refine' | 'done' | 'cancelled';

export interface RenderProgress {
  stage: RenderStage;
  /** 0..1 over the whole job. */
  progress: number;
  samples: number;
  targetSamples: number;
  elapsedMs: number;
}

export interface RenderResult {
  width: number;
  height: number;
  samples: number;
  elapsedMs: number;
  /** Of elapsedMs, the time spent waiting for the scene program to compile (the 'preparing' stage). */
  prepareMs: number;
  /**
   * With FinalJobOptions.checkFinite (render-test only): how many values of the float
   * accumulation target are not finite. One NaN pixel poisons the running mean, so it must be 0.
   */
  nonFinite?: number;
  /** PNG of the finished frame. */
  toBlob(): Promise<Blob>;
}

export interface RenderJob {
  readonly done: Promise<RenderResult | null>;
  cancel(): void;
}

/** What the job needs from the renderer. */
export interface JobHost {
  gl: WebGL2RenderingContext;
  /** The final-quality scene program, or null while it is still compiling. */
  finalProgram(): Program | null;
  blocksProgram: Program;
  compositeProgram: Program;
  vao: WebGLVertexArrayObject;
  noiseTex: WebGLTexture;
  accumFormat: GLenum;
  /** Uploads the frozen heightmap into a new texture the job owns. */
  createHeightTexture(h: Float32Array): WebGLTexture;
  /** Draws the job's image on the canvas (letterboxed). */
  present(job: FinalJob): void;
  /** Called once when the job completes (result) or is aborted (null). */
  finished(job: FinalJob, result: RenderResult | null): void;
}

export interface FinalJobOptions {
  width: number;
  height: number;
  samples: number;
  timeBudgetMs: number;
  onProgress?: (p: RenderProgress) => void;
  /** Read the float accumulation target back once when done and count non-finite values (render-test only). */
  checkFinite?: boolean;
}

type PassKind = 'coarse' | 'medium' | 'full' | 'refine';

interface Pass {
  kind: PassKind;
  /** Image pixels per rendered pixel. */
  block: number;
  /** Rendered size of the whole image in this pass. */
  w: number;
  h: number;
  /** Tile size in rendered pixels. */
  tw: number;
  th: number;
  tilesX: number;
  tilesY: number;
  /** Minimum time the pass takes, so the sweep can be seen (0 = as fast as possible). */
  minMs: number;
  /** Sample index (full pass is sample 0). */
  sample: number;
}

const MIN_RAYS_PER_FRAME = 6_000;
const MAX_RAYS_PER_FRAME = 6_000_000;
/** Frames to wait on a fence before going ahead anyway (a stuck fence must not stall the job). */
const MAX_FENCE_WAITS = 8;
/**
 * Longest gap between two animation frames that counts as render time. A visible page gets a
 * frame every 7 to 33 ms, and the job keeps its frames short (see SLOW_FRAME_MS); a longer gap
 * means frames were stopped or throttled (a backgrounded page, a frozen tab).
 */
const MAX_FRAME_GAP_MS = 250;
/** A frame arriving this late after one that drew work halves the per-frame ray budget. */
const SLOW_FRAME_MS = 100;
/** Shortest stretch of refinement (in time; at least two samples) a sample cost is measured over. */
const COST_WINDOW_MS = 300;
/** Two cost measurements in a row this close (relative) mean the cost has settled. */
const COST_STABLE = 0.2;

/** Sub-pixel sample positions: pixel centre first, then a low-discrepancy R2 sequence. */
export function jitter(sample: number): [number, number] {
  if (sample === 0) return [0.5, 0.5];
  return [(0.5 + sample * 0.7548776662466927) % 1, (0.5 + sample * 0.5698402909980532) % 1];
}

export class FinalJob implements RenderJob {
  readonly done: Promise<RenderResult | null>;
  readonly width: number;
  readonly height: number;
  stage: RenderStage = 'coarse';
  /** Fraction of the current pass drawn, for the scan line. */
  sweep = -1;
  accum: Target | null = null;
  /** The finished frame (RGBA, rows top-down), kept for the PNG and to redraw after a context loss. */
  private image: Uint8ClampedArray | null = null;

  private resolveDone!: (r: RenderResult | null) => void;
  private readonly host: JobHost;
  private readonly opts: FinalJobOptions;
  private readonly uniforms: SceneUniforms;
  private readonly maxHeight: number;
  private heightTex: WebGLTexture | null;
  private low16: Target | null = null;
  private low4: Target | null = null;

  private targetSamples: number;
  private passes: Pass[] = [];
  private passIndex = 0;
  private tileIndex = 0;
  private passStart = 0;
  private samplesDone = 0;
  private readonly requestedSamples: number;
  /** Active time when the current pass started (for its cost). */
  private sampleStart = 0;
  /**
   * True once the per-frame ray budget has stopped ramping up during refinement (the GPU made the
   * job wait or a frame come late, or the budget hit its cap). Samples drawn before that cost
   * more than later ones.
   */
  private rampDone = false;
  /** Active time and samples done at each refinement pass end since the ramp ended. */
  private readonly steady: { t: number; n: number }[] = [];
  /** The previous sample cost measurement (ms), to tell when the cost has settled. */
  private lastCostMs = 0;
  /** Progress, and samples done, when the sample target last changed (see progressValue). */
  private progressBase: number;
  private progressBaseSamples = 1;
  private lastProgress = 0;
  /** Progress and active time when refinement started (the full pass ended). */
  private readonly refineBase: number;
  private refineStartMs = -1;
  /**
   * Active time spent waiting for the scene program before the first pass. The time budget and
   * the sample cost are measured on renderMs (elapsedMs less this), never on the wait.
   */
  private prepMs = 0;

  /** Active render time up to lastTick (see frame). */
  private activeMs = 0;
  private lastTick = performance.now();
  private inFrame = false;
  /** Time the page spent hidden since lastTick, and when it was hidden if it still is. */
  private hiddenMs = 0;
  private hiddenAt: number | null = null;
  private raf = 0;
  private fence: WebGLSync | null = null;
  private fenceWaits = 0;
  private budget = 60_000;
  private lastFrameFull = false;
  private drewLastFrame = false;
  private finishedFlag = false;
  private uniformsApplied = false;

  constructor(host: JobHost, heights: Float32Array, uniforms: SceneUniforms, maxHeight: number, opts: FinalJobOptions) {
    this.host = host;
    this.opts = opts;
    // Before anything is allocated: a program that is still compiling makes this a 'preparing' start.
    if (!host.finalProgram()) this.stage = 'preparing';
    this.width = opts.width;
    this.height = opts.height;
    this.targetSamples = opts.samples;
    this.requestedSamples = opts.samples;
    this.progressBase = this.refineBase = this.passWeight('coarse') + this.passWeight('medium') + this.passWeight('full');
    this.uniforms = uniforms;
    this.maxHeight = maxHeight;
    this.done = new Promise((resolve) => (this.resolveDone = resolve));

    const gl = host.gl;
    this.heightTex = host.createHeightTexture(heights);
    this.accum = createTarget(gl, this.width, this.height, host.accumFormat, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.accum.fbo);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.passes = [
      this.makePass('coarse', 16, 8, 8, 450, 0),
      this.makePass('medium', 4, 16, 16, 1000, 0),
      this.makePass('full', 1, 128, 64, 1800, 0),
    ];
    this.low16 = createTarget(gl, this.passes[0].w, this.passes[0].h, gl.RGBA8, gl.NEAREST);
    this.low4 = createTarget(gl, this.passes[1].w, this.passes[1].h, gl.RGBA8, gl.NEAREST);

    const now = performance.now();
    this.activeMs = now - this.lastTick;
    this.lastTick = now;
    this.passStart = this.sampleStart = this.activeMs;
    if (typeof document !== 'undefined') {
      if (document.visibilityState === 'hidden') this.hiddenAt = now;
      document.addEventListener('visibilitychange', this.onVisibility);
    }
    this.report();
    this.raf = requestAnimationFrame(this.frame);
  }

  cancel(): void {
    this.abort();
  }

  /** Stops the job and frees its GPU resources (except the displayed image); resolves null. */
  abort(contextLost = false): void {
    if (this.finishedFlag) return;
    this.finishedFlag = true;
    cancelAnimationFrame(this.raf);
    this.stopClock();
    if (!contextLost) this.releaseWork();
    this.stage = 'cancelled';
    this.sweep = -1;
    this.report();
    this.resolveDone(null);
    this.host.finished(this, null);
  }

  /** Frees everything, including the displayed image. */
  dispose(contextLost = false): void {
    if (!this.finishedFlag) this.abort(contextLost);
    if (!contextLost) deleteTarget(this.host.gl, this.accum);
    this.accum = null;
    this.image = null;
  }

  /** True for a finished job whose frame can be shown again after a context loss. */
  get canRestore(): boolean {
    return this.stage === 'done' && this.image !== null;
  }

  /** The context was lost: its GPU objects are gone (nothing to delete). The finished frame stays in memory. */
  contextLost(): void {
    this.accum = null;
  }

  /** After a context restore, uploads the finished frame again so present() can show it. */
  restoreImage(): void {
    const image = this.image;
    if (this.stage !== 'done' || !image) return;
    const gl = this.host.gl;
    const { width, height } = this;
    // PNG rows run top-down; GL rows bottom-up.
    const stride = width * 4;
    const rows = new Uint8Array(image.length);
    for (let y = 0; y < height; y++) rows.set(image.subarray((height - 1 - y) * stride, (height - y) * stride), y * stride);
    deleteTarget(gl, this.accum);
    const target = createTarget(gl, width, height, gl.RGBA8, gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, target.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rows);
    this.accum = target;
  }

  /**
   * Render time so far, in ms: the work in every frame, plus the time between frames while the
   * page was visible, up to MAX_FRAME_GAP_MS per gap. Time in a hidden tab is left out.
   */
  get elapsedMs(): number {
    const now = performance.now();
    if (this.inFrame) return this.activeMs + Math.max(0, now - this.lastTick);
    return this.activeMs + this.visibleGap(now);
  }

  /** Render time so far: elapsedMs without the wait for the scene program. What the budget counts. */
  private get renderMs(): number {
    return this.elapsedMs - this.prepMs;
  }

  /** Visible time since lastTick, capped at MAX_FRAME_GAP_MS unless `raw`. */
  private visibleGap(now: number, raw = false): number {
    const hidden = this.hiddenMs + (this.hiddenAt !== null ? now - this.hiddenAt : 0);
    const gap = Math.max(0, now - this.lastTick - hidden);
    return raw ? gap : Math.min(gap, MAX_FRAME_GAP_MS);
  }

  private stopClock(): void {
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
  }

  private readonly onVisibility = (): void => {
    const now = performance.now();
    if (document.visibilityState === 'hidden') {
      if (this.hiddenAt === null) this.hiddenAt = now;
    } else if (this.hiddenAt !== null) {
      this.hiddenMs += now - Math.max(this.hiddenAt, this.lastTick);
      this.hiddenAt = null;
    }
  };

  private makePass(kind: PassKind, block: number, tw: number, th: number, minMs: number, sample: number): Pass {
    const w = Math.ceil(this.width / block);
    const h = Math.ceil(this.height / block);
    return { kind, block, w, h, tw, th, tilesX: Math.ceil(w / tw), tilesY: Math.ceil(h / th), minMs, sample };
  }

  /**
   * Share of the progress bar for the coarse, medium and full passes. Weighted by how long each
   * stage takes on screen (the low-resolution passes are paced), not by ray count, so the bar
   * moves steadily. Refinement shares the rest (0.4 of the bar when samples are requested).
   */
  private passWeight(kind: PassKind): number {
    if (kind === 'refine') return 0;
    if (this.requestedSamples <= 1) return kind === 'coarse' ? 0.13 : kind === 'medium' ? 0.29 : 0.58;
    return kind === 'coarse' ? 0.08 : kind === 'medium' ? 0.17 : 0.35;
  }

  /**
   * 0..1 over the whole job. Refinement passes share what is left of the bar after the full
   * pass, evenly. When the sample target changes, the passes still to come share what is left
   * at that moment, so a re-plan changes how fast the bar moves, never where it is. And as the
   * time budget ends refinement at the latest, the bar also keeps pace with the time left: on a
   * GPU too slow for every sample it follows the clock, whatever the forecast says.
   */
  private progressValue(): number {
    if (this.stage === 'done') return 1;
    const cur = this.passes[this.passIndex];
    const curFrac = cur ? this.tileIndex / (cur.tilesX * cur.tilesY) : 0;
    let p = 0;
    if (this.passIndex < 3) {
      for (let i = 0; i < this.passIndex; i++) p += this.passWeight(this.passes[i].kind);
      if (cur) p += this.passWeight(cur.kind) * curFrac;
    } else {
      const left = this.targetSamples - this.progressBaseSamples;
      const since = this.samplesDone - this.progressBaseSamples + curFrac;
      p = left > 0 ? this.progressBase + ((1 - this.progressBase) * since) / left : this.progressBase;
      const span = this.opts.timeBudgetMs - this.refineStartMs;
      if (this.refineStartMs >= 0 && span > 0) {
        const byTime = Math.min(1, Math.max(0, this.renderMs - this.refineStartMs) / span);
        p = Math.max(p, this.refineBase + (1 - this.refineBase) * byTime);
      }
    }
    return Math.min(p, 0.999);
  }

  private report(): void {
    // Never backwards, whatever the re-planning does.
    this.lastProgress = Math.max(this.lastProgress, this.progressValue());
    const p: RenderProgress = {
      stage: this.stage,
      progress: this.lastProgress,
      samples: this.samplesDone,
      targetSamples: this.targetSamples,
      elapsedMs: this.elapsedMs,
    };
    try {
      this.opts.onProgress?.(p);
    } catch (e) {
      console.error('[cairn] onProgress handler threw', e);
    }
  }

  private frame = (): void => {
    if (this.finishedFlag) return;
    // Active clock: the gap since the last frame counts while the page was visible, up to
    // MAX_FRAME_GAP_MS (a hidden tab gets no frames, and that wait must not eat the budget);
    // the work in a frame always counts.
    const start = performance.now();
    const gap = this.visibleGap(start, true);
    this.activeMs += Math.min(gap, MAX_FRAME_GAP_MS);
    // A late frame after one that drew: the GPU (or the browser) is falling behind, or the page
    // is throttled. Draw less per frame either way; the budget grows back while frames keep up.
    if (gap > SLOW_FRAME_MS && this.drewLastFrame) {
      this.budget = Math.max(MIN_RAYS_PER_FRAME, this.budget * 0.5);
      if (this.passes[this.passIndex]?.kind === 'refine') this.rampDone = true;
    }
    this.drewLastFrame = false;
    this.lastTick = start;
    this.hiddenMs = 0;
    if (this.hiddenAt !== null) this.hiddenAt = start;
    this.inFrame = true;
    this.raf = requestAnimationFrame(this.frame);
    try {
      this.step(this.activeMs);
    } catch (err) {
      // A shader that fails to build, or a lost allocation: give up cleanly, back to the preview.
      console.error('[cairn] final render failed', err);
      this.abort(this.host.gl.isContextLost());
    } finally {
      const end = performance.now();
      this.activeMs += Math.max(0, end - this.lastTick);
      this.lastTick = end;
      this.inFrame = false;
    }
  };

  /** One frame of work; `now` is the active clock (ms) at the start of the frame. */
  private step(now: number): void {
    const gl = this.host.gl;
    if (gl.isContextLost()) return;

    const program = this.host.finalProgram();
    if (!program) {
      // Still compiling: the host keeps the frozen preview frame up, and the clock runs.
      this.stage = 'preparing';
      this.host.present(this);
      this.report();
      return;
    }

    // Back-pressure: never queue more than one frame of render work on the GPU.
    if (this.fence) {
      const status = gl.getSyncParameter(this.fence, gl.SYNC_STATUS);
      if (status !== gl.SIGNALED && ++this.fenceWaits < MAX_FENCE_WAITS) {
        this.budget = Math.max(MIN_RAYS_PER_FRAME, this.budget * 0.8);
        if (this.passes[this.passIndex]?.kind === 'refine') this.rampDone = true;
        // Still draw to the canvas: the browser only refreshes sync status for a context that
        // presents frames, so skipping the draw here could wait on the fence forever.
        this.host.present(this);
        return;
      }
      gl.deleteSync(this.fence);
      this.fence = null;
      this.fenceWaits = 0;
      if (this.lastFrameFull) this.budget = Math.min(MAX_RAYS_PER_FRAME, this.budget * 1.3);
      if (this.budget >= MAX_RAYS_PER_FRAME) this.rampDone = true;
    }

    // The reveal and the budget clock start when the program is ready, so a slow first compile
    // eats neither the pacing nor the samples.
    if (!this.uniformsApplied) {
      this.prepMs = now;
      this.passStart = now;
      this.sampleStart = 0;
    }
    this.prepareProgram(program);
    let rays = 0;
    let limitedByBudget = false;
    while (true) {
      const pass = this.passes[this.passIndex];
      if (!pass) break;
      const tiles = pass.tilesX * pass.tilesY;
      if (this.tileIndex >= tiles) {
        this.completePass(pass, now);
        if (this.passIndex >= this.passes.length) break;
        continue;
      }
      if (pass.minMs > 0) {
        const allowed = Math.ceil((tiles * (now - this.passStart)) / pass.minMs) + 1;
        if (this.tileIndex >= allowed) break;
      }
      const drawn = this.drawTile(program, pass, this.tileIndex);
      this.tileIndex++;
      rays += drawn;
      if (rays >= this.budget) {
        limitedByBudget = true;
        break;
      }
    }
    this.lastFrameFull = limitedByBudget;
    this.drewLastFrame = rays > 0;

    const pass = this.passes[this.passIndex];
    if (pass) {
      this.stage = pass.kind;
      this.sweep = pass.kind === 'refine' ? -1 : this.tileIndex / (pass.tilesX * pass.tilesY);
    }

    if (this.passIndex >= this.passes.length) {
      this.complete();
      return;
    }
    this.host.present(this);
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    this.report();
  }

  private prepareProgram(program: Program): void {
    const gl = this.host.gl;
    program.use();
    if (!this.uniformsApplied) {
      applySceneUniforms(program, this.uniforms);
      gl.uniform1f(program.loc('uMaxHeight'), this.maxHeight);
      gl.uniform2f(program.loc('uImageSize'), this.width, this.height);
      gl.uniform4f(program.loc('uBrush'), 0, 0, 0, 0);
      this.uniformsApplied = true;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.host.noiseTex);
    gl.bindVertexArray(this.host.vao);
  }

  /** Draws one tile; returns the number of primary rays it cost. */
  private drawTile(program: Program, pass: Pass, index: number): number {
    const gl = this.host.gl;
    const col = index % pass.tilesX;
    const rowFromTop = Math.floor(index / pass.tilesX);
    const x0 = col * pass.tw;
    const x1 = Math.min(x0 + pass.tw, pass.w);
    const yTop = pass.h - rowFromTop * pass.th;
    const y0 = Math.max(yTop - pass.th, 0);
    const w = x1 - x0;
    const h = yTop - y0;
    if (w <= 0 || h <= 0) return 0;

    program.use();
    gl.uniform1f(program.loc('uPixelScale'), pass.block);
    const [jx, jy] = jitter(pass.sample);
    gl.uniform2f(program.loc('uJitter'), jx, jy);
    gl.uniform1f(program.loc('uSeed'), pass.sample + 1);

    const accum = this.accum!;
    if (pass.block > 1) {
      const low = pass.block === 16 ? this.low16! : this.low4!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, low.fbo);
      gl.viewport(0, 0, low.width, low.height);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(x0, y0, w, h);
      gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Spread the tile over the full-resolution image as blocks.
      const blocks = this.host.blocksProgram;
      blocks.use();
      gl.uniform1f(blocks.loc('uBlock'), pass.block);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, low.tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, accum.fbo);
      gl.viewport(0, 0, accum.width, accum.height);
      const fx0 = x0 * pass.block;
      const fy0 = y0 * pass.block;
      gl.scissor(fx0, fy0, Math.min(w * pass.block, accum.width - fx0), Math.min(h * pass.block, accum.height - fy0));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
      return w * h;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, accum.fbo);
    gl.viewport(0, 0, accum.width, accum.height);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x0, y0, w, h);
    if (pass.sample > 0) {
      // Running mean: new = old * n/(n+1) + sample/(n+1).
      gl.enable(gl.BLEND);
      gl.blendColor(0, 0, 0, 1 / (pass.sample + 1));
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    } else {
      gl.disable(gl.BLEND);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    return w * h;
  }

  private completePass(pass: Pass, now: number): void {
    this.passIndex++;
    this.tileIndex = 0;
    this.passStart = now;
    const t = this.renderMs;
    const passMs = t - this.sampleStart;
    this.sampleStart = t;
    if (pass.kind === 'full') {
      this.samplesDone = 1;
      this.refineStartMs = t;
      // A paced full pass says nothing about the GPU; one that overran its pacing does.
      this.planRefinement(passMs > pass.minMs * 1.25 ? passMs : 0, false);
    } else if (pass.kind === 'refine') {
      this.samplesDone = pass.sample + 1;
      this.planRefinement(passMs, true);
    }
  }

  /**
   * Queues the next refinement pass, or stops, and re-plans the sample target.
   *
   * The job stops as soon as the time left is less than one more sample costs. The target (the
   * "n of m" readout) is re-planned only from a settled sample cost: while the per-frame ray
   * budget ramps up each sample is cheaper than the one before, and a target planned from them
   * would be cut and then raised again (the readout jumping 2/8, 3/21, 4/30). So the cost is
   * measured only after the ramp, over the latest stretch of at least COST_WINDOW_MS and two
   * samples (samples that finish within one display frame would read as free), and the target
   * moves only when two measurements in a row agree, down by two samples or more, up by three
   * or more (noise in the cost must not make the readout flicker).
   */
  private planRefinement(sampleMs: number, refine: boolean): void {
    const done = this.samplesDone;
    const t = this.renderMs;
    let costMs = 0;
    if (refine && this.rampDone) {
      this.steady.push({ t, n: done });
      for (let i = this.steady.length - 2; i >= 0; i--) {
        const s = this.steady[i];
        if (t - s.t >= COST_WINDOW_MS && done - s.n >= 2) {
          costMs = (t - s.t) / (done - s.n);
          this.steady.splice(0, i); // older entries are not needed any more
          break;
        }
      }
    }
    const settled = costMs > 0 && this.lastCostMs > 0 && Math.abs(costMs - this.lastCostMs) <= COST_STABLE * this.lastCostMs;
    if (costMs > 0) this.lastCostMs = costMs;
    const remainingMs = this.opts.timeBudgetMs - t;
    if (remainingMs < Math.max(sampleMs, costMs)) {
      this.setTarget(done);
    } else if (settled) {
      const next = Math.min(this.requestedSamples, done + Math.floor(remainingMs / costMs));
      if (next <= this.targetSamples - 2 || next >= this.targetSamples + 3) this.setTarget(next);
    }
    if (done < this.targetSamples) this.passes.push(this.makePass('refine', 1, 256, 64, 0, done));
  }

  /** Changes the sample target; the progress bar keeps its position (see progressValue). */
  private setTarget(n: number): void {
    if (n === this.targetSamples) return;
    this.progressBase = Math.min(this.progressValue(), 0.999);
    this.progressBaseSamples = this.samplesDone;
    this.targetSamples = n;
  }

  /** Non-finite values in the accumulation target (0 when it is 8-bit, which cannot hold one). */
  private countNonFinite(accum: Target): number {
    const gl = this.host.gl;
    if (this.host.accumFormat === gl.RGBA8) return 0;
    const values = new Float32Array(this.width * this.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, accum.fbo);
    gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.FLOAT, values);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    let bad = 0;
    for (let i = 0; i < values.length; i++) if (!Number.isFinite(values[i])) bad++;
    return bad;
  }

  private complete(): void {
    const gl = this.host.gl;
    const accum = this.accum!;
    const { width, height } = this;
    const nonFinite = this.opts.checkFinite ? this.countNonFinite(accum) : undefined;
    // Resolve to 8-bit for the PNG.
    const resolve = createTarget(gl, width, height, gl.RGBA8, gl.NEAREST);
    const comp = this.host.compositeProgram;
    comp.use();
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, accum.tex);
    gl.uniform1i(comp.loc('uImage'), 3);
    gl.uniform1f(comp.loc('uOpaque'), 1);
    gl.uniform1f(comp.loc('uSweep'), -1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, resolve.fbo);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.host.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const raw = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    deleteTarget(gl, resolve);

    // GL rows run bottom-up; PNG rows top-down.
    const stride = width * 4;
    const pixels = new Uint8ClampedArray(raw.length);
    for (let y = 0; y < height; y++) {
      pixels.set(raw.subarray((height - 1 - y) * stride, (height - y) * stride), y * stride);
    }

    this.finishedFlag = true;
    cancelAnimationFrame(this.raf);
    this.stopClock();
    this.releaseWork();
    this.image = pixels;
    this.stage = 'done';
    this.sweep = -1;
    const elapsedMs = this.elapsedMs;
    const samples = this.samplesDone;
    let blob: Promise<Blob> | null = null;
    const result: RenderResult = {
      width,
      height,
      samples,
      elapsedMs,
      prepareMs: this.prepMs,
      ...(nonFinite === undefined ? {} : { nonFinite }),
      toBlob: () => (blob ??= encodePng(pixels, width, height)),
    };
    this.report();
    this.host.finished(this, result);
    this.resolveDone(result);
  }

  private releaseWork(): void {
    const gl = this.host.gl;
    if (this.fence) gl.deleteSync(this.fence);
    this.fence = null;
    deleteTarget(gl, this.low16);
    deleteTarget(gl, this.low4);
    this.low16 = this.low4 = null;
    if (this.heightTex) gl.deleteTexture(this.heightTex);
    this.heightTex = null;
  }
}

function encodePng(pixels: Uint8ClampedArray, width: number, height: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Could not create a 2D canvas to encode the PNG'));
  ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'),
  );
}
