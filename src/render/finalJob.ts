/**
 * The progressive final render.
 *
 * Passes, each drawn in tiles in scanline order from the top of the image down:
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
 */
import { applySceneUniforms, type SceneUniforms } from './uniforms';
import { createTarget, deleteTarget, type Program, type Target } from './gl';

export type RenderStage = 'coarse' | 'medium' | 'full' | 'refine' | 'done' | 'cancelled';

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
  private sampleStart = 0;

  private readonly t0 = performance.now();
  private raf = 0;
  private fence: WebGLSync | null = null;
  private fenceWaits = 0;
  private budget = 60_000;
  private lastFrameFull = false;
  private finishedFlag = false;
  private uniformsApplied = false;

  constructor(host: JobHost, heights: Float32Array, uniforms: SceneUniforms, maxHeight: number, opts: FinalJobOptions) {
    this.host = host;
    this.opts = opts;
    this.width = opts.width;
    this.height = opts.height;
    this.targetSamples = opts.samples;
    this.requestedSamples = opts.samples;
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

    this.passStart = performance.now();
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
  }

  get elapsedMs(): number {
    return performance.now() - this.t0;
  }

  private makePass(kind: PassKind, block: number, tw: number, th: number, minMs: number, sample: number): Pass {
    const w = Math.ceil(this.width / block);
    const h = Math.ceil(this.height / block);
    return { kind, block, w, h, tw, th, tilesX: Math.ceil(w / tw), tilesY: Math.ceil(h / th), minMs, sample };
  }

  /**
   * Share of the progress bar for one pass. Weighted by how long each stage takes on screen
   * (the low-resolution passes are paced), not by ray count, so the bar moves steadily.
   */
  private passWeight(pass: Pass): number {
    const refines = this.targetSamples - 1;
    if (refines <= 0) return pass.kind === 'coarse' ? 0.13 : pass.kind === 'medium' ? 0.29 : 0.58;
    if (pass.kind === 'refine') return 0.4 / refines;
    return pass.kind === 'coarse' ? 0.08 : pass.kind === 'medium' ? 0.17 : 0.35;
  }

  private progressValue(): number {
    if (this.stage === 'done') return 1;
    let p = 0;
    for (let i = 0; i < this.passIndex && i < this.passes.length; i++) p += this.passWeight(this.passes[i]);
    const cur = this.passes[this.passIndex];
    if (cur) p += (this.passWeight(cur) * this.tileIndex) / (cur.tilesX * cur.tilesY);
    return Math.min(p, 0.999);
  }

  private report(): void {
    const p: RenderProgress = {
      stage: this.stage,
      progress: this.progressValue(),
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

  private frame = (now: number): void => {
    if (this.finishedFlag) return;
    this.raf = requestAnimationFrame(this.frame);
    try {
      this.step(now);
    } catch (err) {
      // A shader that fails to build, or a lost allocation: give up cleanly, back to the preview.
      console.error('[cairn] final render failed', err);
      this.abort(this.host.gl.isContextLost());
    }
  };

  private step(now: number): void {
    const gl = this.host.gl;
    if (gl.isContextLost()) return;

    const program = this.host.finalProgram();
    if (!program) {
      this.host.present(this);
      return;
    }

    // Back-pressure: never queue more than one frame of render work on the GPU.
    if (this.fence) {
      const status = gl.getSyncParameter(this.fence, gl.SYNC_STATUS);
      if (status !== gl.SIGNALED && ++this.fenceWaits < MAX_FENCE_WAITS) {
        this.budget = Math.max(MIN_RAYS_PER_FRAME, this.budget * 0.8);
        // Still draw to the canvas: the browser only refreshes sync status for a context that
        // presents frames, so skipping the draw here could wait on the fence forever.
        this.host.present(this);
        return;
      }
      gl.deleteSync(this.fence);
      this.fence = null;
      this.fenceWaits = 0;
      if (this.lastFrameFull) this.budget = Math.min(MAX_RAYS_PER_FRAME, this.budget * 1.3);
    }

    // The reveal starts when the program is ready, so a slow first compile does not eat the pacing.
    if (!this.uniformsApplied) this.passStart = now;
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
    if (pass.kind === 'full' || pass.kind === 'refine') {
      this.samplesDone = pass.sample + 1;
      this.planRefinement(pass.kind === 'refine' ? performance.now() - this.sampleStart : 0);
      this.sampleStart = performance.now();
    }
  }

  /**
   * Sets the sample target from the time left and the cost of the last sample (so it can rise
   * again once the per-frame budget has ramped up), then queues the next refinement pass.
   */
  private planRefinement(lastSampleMs: number): void {
    if (lastSampleMs > 0) {
      const remainingMs = this.opts.timeBudgetMs - this.elapsedMs;
      const affordable = this.samplesDone + Math.max(0, Math.floor(remainingMs / lastSampleMs));
      this.targetSamples = Math.max(this.samplesDone, Math.min(this.requestedSamples, affordable));
    }
    if (this.samplesDone < this.targetSamples) {
      this.passes.push(this.makePass('refine', 1, 256, 64, 0, this.samplesDone));
    }
  }

  private complete(): void {
    const gl = this.host.gl;
    const accum = this.accum!;
    const { width, height } = this;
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
    this.releaseWork();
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
