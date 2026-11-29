/**
 * Renderer look-dev page (render-test.html). Not part of the production build.
 *
 * Hash options, e.g. render-test.html#sky=dusk&mat=sandstone&water=1&level=0.25:
 *   sky, mat, preset, seed, water=0|1, level, haze, az, el, yaw, pitch, dist, fov, scale
 *   cover, cloudh, fog, fogh  the atmosphere: cloud coverage and height, fog density and height,
 *                             each 0..1 (defaults 0.5, 0.5, 0, 0.3: the preset's own deck, no fog)
 *   atm=<sky id>              the atmosphere that sky preset suggests (cover etc. still override)
 *   brush=u,v,radius,mode     draw the brush cursor
 *   final                     run a final render (w, h, samples, budget ms; default 640 x 360) and show it
 *   snap=<ms>                 with final: report ready mid-render, for screenshots of the reveal
 *   compile                   time blocking compiles of both scene programs
 *   lose                      lose and restore the WebGL context, then draw again
 *   swatches                  overlay the sky and material swatches
 *   patch                     check that a patch upload draws the same frame as a full upload
 *   nofloat                   hide the float texture extensions to exercise the fallbacks
 *   png                       with final: show the encoded PNG 1:1 instead of the canvas
 *   bench                     120 GPU-synced preview frames; ms/frame and fps in stats
 * Sets window.__cairn = { ready: true, stats } when done, or { error }.
 */
import { DEFAULT_SCENE } from '../scene/defaults';
import { normalizeScene } from '../scene/validate';
import { MATERIAL_IDS, SKY_PRESET_IDS, TERRAIN_PRESET_IDS, type BrushMode, type Scene } from '../scene/types';
import { buildHeightmap } from '../terrain';
import { CairnRenderer, type RenderProgress } from './renderer';
import { createProgram, createShader } from './gl';
import { SKY_PRESETS } from '../sky/presets';
import { MATERIALS } from '../materials/materials';
import { FINAL_QUALITY, fullscreenVertexSource, PREVIEW_QUALITY, sceneFragmentSource } from './shaders';

type Win = Window & { __cairn?: Record<string, unknown> };
const win = window as Win;

function options(): URLSearchParams {
  return new URLSearchParams(location.hash.replace(/^#/, ''));
}

function num(o: URLSearchParams, key: string, fallback: number): number {
  const v = o.get(key);
  const n = v === null || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function pick<T extends string>(o: URLSearchParams, key: string, ids: readonly T[], fallback: T): T {
  const v = o.get(key);
  return v !== null && (ids as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** The atmosphere from the hash: atm=<sky id> starts from that preset's suggestion. */
function atmosphereFrom(o: URLSearchParams): Scene['sky']['atmosphere'] {
  const base = SKY_PRESETS[pick(o, 'atm', SKY_PRESET_IDS, 'clear')].suggested.atmosphere;
  const start = o.has('atm') ? base : DEFAULT_SCENE.sky.atmosphere;
  const raw = {
    clouds: { coverage: num(o, 'cover', start.clouds.coverage), altitude: num(o, 'cloudh', start.clouds.altitude) },
    fog: { density: num(o, 'fog', start.fog.density), height: num(o, 'fogh', start.fog.height) },
  };
  // Clamped and snapped like a link, without touching the other hash options.
  return normalizeScene({ sky: { atmosphere: raw } }).sky.atmosphere;
}

function sceneFrom(o: URLSearchParams): Scene {
  const d = DEFAULT_SCENE;
  return {
    v: d.v,
    terrain: {
      seed: num(o, 'seed', d.terrain.seed) >>> 0,
      preset: pick(o, 'preset', TERRAIN_PRESET_IDS, d.terrain.preset),
      strokes: [],
    },
    sky: {
      preset: pick(o, 'sky', SKY_PRESET_IDS, d.sky.preset),
      sun: { azimuth: num(o, 'az', d.sky.sun.azimuth), elevation: num(o, 'el', d.sky.sun.elevation) },
      haze: num(o, 'haze', d.sky.haze),
      atmosphere: atmosphereFrom(o),
    },
    material: { id: pick(o, 'mat', MATERIAL_IDS, d.material.id) },
    water: { enabled: o.has('water') ? o.get('water') !== '0' : d.water.enabled, level: num(o, 'level', d.water.level) },
    camera: {
      yaw: num(o, 'yaw', d.camera.yaw),
      pitch: num(o, 'pitch', d.camera.pitch),
      distance: num(o, 'dist', d.camera.distance),
      fov: num(o, 'fov', d.camera.fov),
    },
  };
}

const nextFrame = () => new Promise<number>((r) => requestAnimationFrame(r));

async function main(): Promise<void> {
  const o = options();
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const hud = document.getElementById('hud') as HTMLDivElement;
  const scene = sceneFrom(o);
  const t0 = performance.now();
  const heights = buildHeightmap(scene.terrain);
  const genMs = performance.now() - t0;

  if (o.has('nofloat')) {
    // Pretend float filtering and float render targets are missing, to exercise the fallbacks
    // (R16F heightmap, RGBA8 accumulation).
    const real = WebGL2RenderingContext.prototype.getExtension;
    const hidden = new Set(['OES_texture_float_linear', 'EXT_color_buffer_float', 'EXT_color_buffer_half_float']);
    WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
      return hidden.has(name) ? null : real.call(this, name);
    } as typeof real;
  }
  const renderer = new CairnRenderer(canvas);
  renderer.setPreviewScale(num(o, 'scale', 0.75));
  renderer.setHeightmap(heights);
  renderer.setScene(scene);
  const brush = o.get('brush')?.split(',');
  if (brush && brush.length >= 3) {
    renderer.setBrushCursor({
      u: Number(brush[0]),
      v: Number(brush[1]),
      radius: Number(brush[2]),
      mode: (brush[3] as BrushMode) ?? 'raise',
    });
  }
  renderer.renderPreview();

  const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
  const px = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const t1 = performance.now();
  sync();
  const firstFrameMs = performance.now() - t1;
  const stats: Record<string, unknown> = {
    canvas: [canvas.width, canvas.height],
    heightmapMs: +genMs.toFixed(1),
    firstFrameMs: +firstFrameMs.toFixed(1),
  };

  if (o.has('compile')) {
    // Blocking compile + link of both scene programs, to measure shader compile cost.
    const vs = createShader(gl, gl.VERTEX_SHADER, fullscreenVertexSource(), 'vs');
    for (const [name, q] of [
      ['preview', PREVIEW_QUALITY],
      ['final', FINAL_QUALITY],
    ] as const) {
      const src = sceneFragmentSource(q);
      // A unique comment defeats the browser's program cache.
      src.code += `\n// ${Math.random()}\n`;
      const tc = performance.now();
      const fs = createShader(gl, gl.FRAGMENT_SHADER, src, name);
      const prog = createProgram(gl, vs, fs, name);
      stats[`compile_${name}_ms`] = Math.round(performance.now() - tc);
      gl.deleteProgram(prog);
      gl.deleteShader(fs);
    }
  }

  if (o.has('bench')) {
    for (let i = 0; i < 5; i++) {
      renderer.renderPreview();
      sync();
    }
    const frames = 120;
    const tb = performance.now();
    for (let i = 0; i < frames; i++) {
      renderer.renderPreview();
      sync();
    }
    const ms = (performance.now() - tb) / frames;
    stats.benchFrames = frames;
    stats.msPerFrame = +ms.toFixed(2);
    stats.fps = +(1000 / ms).toFixed(1);
    stats.previewMs = +renderer.getStats().previewMs.toFixed(2);
    hud.textContent = `preview ${ms.toFixed(2)} ms/frame, ${(1000 / ms).toFixed(1)} fps`;
  }

  if (o.has('final')) {
    const width = num(o, 'w', 640);
    const height = num(o, 'h', 360);
    const stages: Record<string, number> = {};
    let frames = 0;
    let last: RenderProgress | null = null;
    const job = renderer.startFinalRender({
      width,
      height,
      samples: o.has('samples') ? num(o, 'samples', 16) : undefined,
      timeBudgetMs: o.has('budget') ? num(o, 'budget', 18000) : undefined,
      onProgress: (p) => {
        frames++;
        last = p;
        if (!(p.stage in stages)) stages[p.stage] = Math.round(p.elapsedMs);
        hud.textContent = `${p.stage} ${(p.progress * 100).toFixed(0)}%  ${p.samples}/${p.targetSamples} samples  ${(p.elapsedMs / 1000).toFixed(2)} s`;
      },
    });
    if (o.has('snap')) {
      // Screenshot the render in progress: report ready after `snap` ms, mid-job.
      await new Promise((r) => setTimeout(r, num(o, 'snap', 1000)));
      await nextFrame();
      stats.snapProgress = last;
      win.__cairn = { ready: true, stats };
      return;
    }
    const result = await job.done;
    if (!result) throw new Error('final render was cancelled');
    const blob = await result.toBlob();
    stats.final = {
      width: result.width,
      height: result.height,
      samples: result.samples,
      elapsedMs: Math.round(result.elapsedMs),
      stageStartMs: stages,
      progressCallbacks: frames,
      lastProgress: last,
      pngBytes: blob.size,
      mode: renderer.mode,
    };
    if (o.has('png')) {
      const img = document.getElementById('png') as HTMLImageElement;
      img.src = URL.createObjectURL(blob);
      await img.decode();
      img.style.display = 'block';
      canvas.style.display = 'none';
      hud.style.display = 'none';
    }
  }

  if (o.has('patch')) {
    // A patch upload must give exactly the same frame as a full upload of the same heights.
    const N = 256;
    const rect = { x0: 90, y0: 120, x1: 150, y1: 170 };
    for (let y = rect.y0; y < rect.y1; y++) {
      for (let x = rect.x0; x < rect.x1; x++) {
        const d = Math.hypot(x - 120, y - 145) / 25;
        heights[y * N + x] = Math.min(1, heights[y * N + x] + 0.4 * Math.max(0, 1 - d * d));
      }
    }
    const t = performance.now();
    renderer.updateHeightmap(heights, rect);
    stats.patchUploadMs = +(performance.now() - t).toFixed(3);
    const grab = () => {
      renderer.renderPreview();
      const out = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, out);
      return out;
    };
    const a = grab();
    renderer.setHeightmap(heights);
    const b = grab();
    let diff = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
    stats.patchVsFullDiffBytes = diff;
  }

  if (o.has('lose')) {
    // Lose and restore the context, then draw again: the renderer must survive it.
    const ext = gl.getExtension('WEBGL_lose_context');
    if (!ext) throw new Error('WEBGL_lose_context unavailable');
    const lost = new Promise((r) => canvas.addEventListener('webglcontextlost', r, { once: true }));
    const restored = new Promise((r) => canvas.addEventListener('webglcontextrestored', r, { once: true }));
    ext.loseContext();
    await lost;
    renderer.renderPreview(); // must be a harmless no-op while lost
    const job = renderer.startFinalRender({ width: 64, height: 36 });
    stats.jobWhileLost = (await job.done) === null ? 'null' : 'result';
    // Let the browser finish dispatching the lost event before asking for the context back.
    await new Promise((r) => setTimeout(r, 50));
    ext.restoreContext();
    await restored;
    renderer.setHeightmap(heights);
    renderer.renderPreview();
    stats.restored = !gl.isContextLost();
  }

  if (o.has('swatches')) showSwatches();

  await nextFrame();
  sync();
  win.__cairn = { ready: true, stats };
}

/** Overlays every sky and material swatch, as the UI would show them. */
function showSwatches(): void {
  const wrap = document.createElement('div');
  wrap.style.cssText =
    'position:fixed;left:16px;top:16px;display:flex;flex-direction:column;gap:14px;padding:16px;background:#1b1c1f;border-radius:10px;font:12px system-ui;color:#ccd';
  const row = (items: { label: string; swatch: string }[], round: boolean) => {
    const r = document.createElement('div');
    r.style.cssText = 'display:flex;gap:14px';
    for (const it of items) {
      const cell = document.createElement('div');
      cell.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:6px;width:72px';
      const tile = document.createElement('div');
      tile.style.cssText = `width:56px;height:56px;border-radius:${round ? '50%' : '28px 28px 6px 6px'};background:${it.swatch}`;
      const label = document.createElement('span');
      label.textContent = it.label;
      cell.append(tile, label);
      r.append(cell);
    }
    wrap.append(r);
  };
  row(SKY_PRESET_IDS.map((id) => SKY_PRESETS[id]), false);
  row(MATERIAL_IDS.map((id) => MATERIALS[id]), true);
  document.body.append(wrap);
}

main().catch((err: unknown) => {
  console.error(err);
  win.__cairn = { ready: false, error: String(err instanceof Error ? err.message : err) };
});
