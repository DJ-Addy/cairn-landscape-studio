/**
 * FinalJob scheduling against a simulated GPU: a fake WebGL context that only counts the rays
 * the job draws, a clock that moves one display frame (16.7 ms) per animation frame, and a GPU
 * that works through the submitted rays at a fixed rate (the fence signals once it is idle).
 * This checks the job's time keeping and progress reporting, not its pixels (the smoke and e2e
 * runs cover those on a real GPU).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FINAL_RENDER_HEIGHT, FINAL_RENDER_WIDTH } from '../scene/constants';
import { DEFAULT_SCENE } from '../scene/defaults';
import { FinalJob, type JobHost, type RenderProgress, type RenderResult } from './finalJob';
import type { Program } from './gl';
import { buildSceneUniforms } from './uniforms';

const RAYS = FINAL_RENDER_WIDTH * FINAL_RENDER_HEIGHT;
const FRAME_MS = 1000 / 60;

interface Sim {
  now: number;
  /** GPU speed. */
  raysPerMs: number;
  gpuBusyUntil: number;
  pendingRays: number;
  scissorArea: number;
  scissor: [number, number, number, number];
  viewport: [number, number];
  /** Every scene-program draw: the render target size and the tile (scissor) drawn into it. */
  draws: { vw: number; vh: number; x: number; y: number; w: number; h: number }[] | null;
  sceneBound: boolean;
  frames: Map<number, FrameRequestCallback>;
  nextFrame: number;
}

let sim: Sim;

function fakeGl(): WebGL2RenderingContext {
  const consts = new Map<string, number>();
  const fns: Record<string, (...args: never[]) => unknown> = {
    isContextLost: () => false,
    checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    getSyncParameter: () => (sim.now >= sim.gpuBusyUntil ? gl.SIGNALED : gl.UNSIGNALED),
    scissor: (x: number, y: number, w: number, h: number) => {
      sim.scissorArea = w * h;
      sim.scissor = [x, y, w, h];
    },
    viewport: (_x: number, _y: number, w: number, h: number) => {
      sim.viewport = [w, h];
    },
    drawArrays: () => {
      if (!sim.sceneBound) return;
      sim.pendingRays += sim.scissorArea;
      const [x, y, w, h] = sim.scissor;
      sim.draws?.push({ vw: sim.viewport[0], vh: sim.viewport[1], x, y, w, h });
    },
    flush: () => {
      sim.gpuBusyUntil = Math.max(sim.gpuBusyUntil, sim.now) + sim.pendingRays / sim.raysPerMs;
      sim.pendingRays = 0;
    },
  };
  const gl = new Proxy({} as WebGL2RenderingContext, {
    get(_t, prop: string) {
      if (prop in fns) return fns[prop];
      if (/^[A-Z][A-Z0-9_]*$/.test(prop)) {
        if (!consts.has(prop)) consts.set(prop, consts.size + 1);
        return consts.get(prop);
      }
      return () => ({});
    },
  });
  return gl;
}

function fakeProgram(gl: WebGL2RenderingContext, scene: boolean): Program {
  return {
    gl,
    use: () => {
      sim.sceneBound = scene;
    },
    loc: () => ({}) as WebGLUniformLocation,
  } as unknown as Program;
}

interface Run {
  result: RenderResult | null;
  progress: RenderProgress[];
  /** Wall time the job took, hidden time included. */
  wallMs: number;
}

/** A minimal `document` for the Page Visibility API. */
function fakeDocument() {
  const listeners = new Set<() => void>();
  const doc = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (_type: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_type: string, fn: () => void) => listeners.delete(fn),
    set(state: DocumentVisibilityState) {
      doc.visibilityState = state;
      for (const fn of [...listeners]) fn();
    },
    listeners,
  };
  vi.stubGlobal('document', doc);
  return doc;
}

interface RunOptions {
  /**
   * From `at` ms into the job, for `ms` ms: no animation frames (or one every `every` ms, like a
   * background tab in headless Chrome); with `visibility` the page reports itself hidden meanwhile.
   */
  hide?: { at: number; ms: number; every?: number; visibility?: ReturnType<typeof fakeDocument> };
  /** The browser holds each frame until the GPU has finished the work already submitted. */
  gpuBound?: boolean;
  /** The scene program is still compiling for this long after the job starts (finalProgram is null). */
  compileMs?: number;
}

function runJob(raysPerMs: number, timeBudgetMs: number, { hide, gpuBound, compileMs = 0 }: RunOptions = {}): Run {
  sim.raysPerMs = raysPerMs;
  const gl = fakeGl();
  let result: RenderResult | null | undefined;
  const started = sim.now;
  const host: JobHost = {
    gl,
    finalProgram: () => (sim.now - started >= compileMs ? fakeProgram(gl, true) : null),
    blocksProgram: fakeProgram(gl, false),
    compositeProgram: fakeProgram(gl, false),
    vao: {} as WebGLVertexArrayObject,
    noiseTex: {} as WebGLTexture,
    accumFormat: 1,
    createHeightTexture: () => ({}) as WebGLTexture,
    present: () => {},
    finished: (_job, r) => {
      result = r;
    },
  };
  const progress: RenderProgress[] = [];
  const t0 = sim.now;
  new FinalJob(host, new Float32Array(256 * 256), buildSceneUniforms(DEFAULT_SCENE), 0.42, {
    width: FINAL_RENDER_WIDTH,
    height: FINAL_RENDER_HEIGHT,
    samples: 32,
    timeBudgetMs,
    onProgress: (p) => progress.push(p),
  });
  const tick = () => {
    const due = [...sim.frames.values()];
    sim.frames.clear();
    for (const cb of due) cb(sim.now);
  };
  let hidden = false;
  for (let i = 0; i < 200_000 && result === undefined; i++) {
    sim.now += FRAME_MS;
    if (gpuBound) sim.now = Math.max(sim.now, sim.gpuBusyUntil);
    if (hide && !hidden && sim.now - t0 >= hide.at) {
      hidden = true;
      hide.visibility?.set('hidden');
      const end = sim.now + hide.ms;
      if (hide.every) {
        for (sim.now += hide.every; sim.now < end && result === undefined; sim.now += hide.every) tick();
      }
      sim.now = end;
      hide.visibility?.set('visible');
    }
    tick();
  }
  expect(result).not.toBeUndefined();
  return { result: result ?? null, progress, wallMs: sim.now - t0 };
}

function expectMonotonic(progress: RenderProgress[]): void {
  for (let i = 1; i < progress.length; i++) {
    expect(progress[i].progress).toBeGreaterThanOrEqual(progress[i - 1].progress);
    expect(progress[i].elapsedMs).toBeGreaterThanOrEqual(progress[i - 1].elapsedMs);
  }
  expect(progress[progress.length - 1].stage).toBe('done');
  expect(progress[progress.length - 1].progress).toBe(1);
}

/** Sample targets the job announced once it started refining. */
const targets = (progress: RenderProgress[]) => progress.filter((p) => p.stage === 'refine').map((p) => p.targetSamples);

beforeEach(() => {
  sim = {
    now: 1000,
    raysPerMs: 1,
    gpuBusyUntil: 0,
    pendingRays: 0,
    scissorArea: 0,
    scissor: [0, 0, 0, 0],
    viewport: [0, 0],
    draws: null,
    sceneBound: false,
    frames: new Map(),
    nextFrame: 0,
  };
  vi.spyOn(performance, 'now').mockImplementation(() => sim.now);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    sim.frames.set(++sim.nextFrame, cb);
    return sim.nextFrame;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => sim.frames.delete(id));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('FinalJob tiles', () => {
  it('each pass tiles its frame exactly once: one coarse and one medium pass, then every sample over the full frame', () => {
    sim.draws = [];
    const run = runJob(RAYS / 15, 18_000);
    expect(run.result?.samples).toBe(32);
    const coverage = new Map<string, { vw: number; vh: number; count: Uint8Array }>();
    for (const d of sim.draws) {
      const key = `${d.vw}x${d.vh}`;
      let c = coverage.get(key);
      if (!c) coverage.set(key, (c = { vw: d.vw, vh: d.vh, count: new Uint8Array(d.vw * d.vh) }));
      // Every tile stays inside its render target.
      expect(d.x).toBeGreaterThanOrEqual(0);
      expect(d.y).toBeGreaterThanOrEqual(0);
      expect(d.x + d.w).toBeLessThanOrEqual(d.vw);
      expect(d.y + d.h).toBeLessThanOrEqual(d.vh);
      for (let y = d.y; y < d.y + d.h; y++) for (let x = d.x; x < d.x + d.w; x++) c.count[y * d.vw + x]++;
    }
    const expected: Record<string, number> = {
      [`${FINAL_RENDER_WIDTH / 16}x${FINAL_RENDER_HEIGHT / 16}`]: 1, // coarse: 16 px blocks
      [`${FINAL_RENDER_WIDTH / 4}x${FINAL_RENDER_HEIGHT / 4}`]: 1, // medium: 4 px blocks
      [`${FINAL_RENDER_WIDTH}x${FINAL_RENDER_HEIGHT}`]: 32, // the full pass and 31 refinement samples
    };
    expect([...coverage.keys()].sort()).toEqual(Object.keys(expected).sort());
    for (const [key, c] of coverage) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const n of c.count) {
        lo = Math.min(lo, n);
        hi = Math.max(hi, n);
      }
      expect({ key, lo, hi }).toEqual({ key, lo: expected[key], hi: expected[key] });
    }
  });
});

describe('FinalJob scheduling', () => {
  it('a fast GPU gets every sample, with a steady target and a bar that only moves forward', () => {
    const run = runJob(RAYS / 15, 18_000);
    expect(run.result?.samples).toBe(32);
    expect(run.result!.elapsedMs).toBeLessThan(6000);
    expect(new Set(targets(run.progress))).toEqual(new Set([32]));
    expectMonotonic(run.progress);
  });

  it('a short budget on a fast GPU: no target cut from the ramp-up samples, no jumping target', () => {
    // The review's repro: a short budget stands in for a slower GPU. Before the fix the target
    // went 32 -> 8 -> 21 -> ... and the bar moved backwards (this case fails on the old code).
    const run = runJob(RAYS / 15, 4000);
    const t = targets(run.progress);
    const samples = run.result!.samples;
    expect(samples).toBeGreaterThan(24);
    // Every announced target is close to what the job really reached...
    for (const x of t) expect(x).toBeGreaterThanOrEqual(samples - 2);
    // ...and it is corrected upwards at most once, by at most two.
    const rises = t.filter((x, i) => i > 0 && x > t[i - 1]);
    expect(rises.length).toBeLessThanOrEqual(1);
    for (let i = 1; i < t.length; i++) expect(t[i] - t[i - 1]).toBeLessThanOrEqual(2);
    expectMonotonic(run.progress);
    expect(run.result!.elapsedMs).toBeLessThan(4000 + 100);
  });

  it('a slow GPU: the target is cut once to what fits, the bar never goes back, the budget holds', () => {
    const run = runJob(RAYS / 900, 18_000); // 0.9 s per sample
    const t = targets(run.progress);
    expect(Math.min(...t)).toBeLessThan(32);
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeLessThanOrEqual(t[i - 1]);
    expectMonotonic(run.progress);
    expect(run.result!.samples).toBeGreaterThanOrEqual(12);
    expect(run.result!.elapsedMs).toBeLessThan(18_000 + 900);
    // The bar keeps pace with the time budget: no long stall followed by a jump to the end.
    const refine = run.progress.filter((p) => p.stage === 'refine');
    expect(refine[refine.length - 1].progress).toBeGreaterThan(0.9);
    for (let i = 1; i < refine.length; i++) {
      const dt = refine[i].elapsedMs - refine[i - 1].elapsedMs;
      if (dt > 0) expect((refine[i].progress - refine[i - 1].progress) / dt).toBeLessThan(0.4 / 2000);
    }
  });

  it('a very slow GPU stops refining once another sample would overrun the budget', () => {
    const run = runJob(RAYS / 6000, 18_000); // 6 s per sample: the full pass overruns its pacing
    expectMonotonic(run.progress);
    expect(run.result!.samples).toBeLessThanOrEqual(3);
    expect(run.result!.elapsedMs).toBeLessThan(20_000);
  });

  it('time in a hidden tab is not render time', () => {
    const base = runJob(RAYS / 15, 18_000);
    // Hidden for 20 s in the middle of the full pass, as when the user checks another tab.
    const doc = fakeDocument();
    const run = runJob(RAYS / 15, 18_000, { hide: { at: 2500, ms: 20_000, visibility: doc } });
    expect(run.wallMs).toBeGreaterThan(20_000);
    expect(run.result!.samples).toBe(32);
    expect(Math.abs(run.result!.elapsedMs - base.result!.elapsedMs)).toBeLessThan(100);
    expectMonotonic(run.progress);
    // The job stops listening once it is done.
    expect(doc.listeners.size).toBe(0);
  });

  it('a long stall without a visibility change counts as a quarter second', () => {
    // Animation frames stop but the page never reports itself hidden (a frozen tab).
    const base = runJob(RAYS / 15, 18_000);
    const run = runJob(RAYS / 15, 18_000, { hide: { at: 2500, ms: 20_000 } });
    expect(run.result!.samples).toBe(32);
    expect(run.result!.elapsedMs).toBeLessThan(base.result!.elapsedMs + 300);
    expectMonotonic(run.progress);
  });

  it('a background tab throttled to one frame a second keeps its samples', () => {
    // Headless Chrome: a tab behind another one still reports itself visible but gets 1 frame/s.
    const run = runJob(RAYS / 15, 18_000, { hide: { at: 2500, ms: 16_000, every: 1000 } });
    expect(run.result!.samples).toBe(32);
    expect(run.result!.elapsedMs).toBeLessThan(10_000);
    expectMonotonic(run.progress);
  });

  it('a program still compiling: the job shows the preparing stage with the clock running, and the wait costs no samples', () => {
    // A slow GPU (0.9 s a sample, so the 18 s budget binds) waiting 8 s for its program, as a
    // first render with objects does on a cold shader cache.
    const base = runJob(RAYS / 900, 18_000);
    const run = runJob(RAYS / 900, 18_000, { compileMs: 8000 });
    const preparing = run.progress.filter((p) => p.stage === 'preparing');
    expect(preparing.length).toBeGreaterThan(100);
    expect(preparing[0].elapsedMs).toBeLessThan(100);
    expect(preparing[preparing.length - 1].elapsedMs).toBeGreaterThan(7800);
    for (const p of preparing) expect(p.progress).toBe(0);
    // The budget clock starts with the program: the same samples as without the wait...
    expect(Math.abs(run.result!.samples - base.result!.samples)).toBeLessThanOrEqual(1);
    // ...and elapsedMs is what the user waited, the compile included.
    expect(run.result!.prepareMs).toBeGreaterThan(7900);
    expect(run.result!.prepareMs).toBeLessThan(8100);
    expect(Math.abs(run.result!.elapsedMs - run.result!.prepareMs - base.result!.elapsedMs)).toBeLessThan(200);
    expect(base.result!.prepareMs).toBeLessThan(50);
    expectMonotonic(run.progress);
  });

  it('a slow GPU that holds back frames: its frames get short again and its time counts in full', () => {
    const run = runJob(RAYS / 900, 18_000, { gpuBound: true }); // 0.9 s per sample
    expect(run.result!.elapsedMs).toBeGreaterThan(run.wallMs * 0.97);
    expect(run.wallMs).toBeLessThan(18_000 + 1000);
    expect(run.result!.samples).toBeGreaterThanOrEqual(12);
    expectMonotonic(run.progress);
  });
});
