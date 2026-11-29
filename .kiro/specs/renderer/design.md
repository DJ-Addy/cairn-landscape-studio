# Design: Live preview and progressive render

## Overview

`src/render/` owns WebGL2. `CairnRenderer` wraps one canvas, one heightmap texture and one ray-march program that serves both the live preview and the final render. A small state machine (`preview` → `rendering` → `result`) decides what the canvas shows. The final render is a `RenderJob` that advances itself with `requestAnimationFrame` in tiles, through coarse, medium, full and refine passes, so the interface stays responsive and Cancel works at any time.

The renderer is the PRD's biggest schedule risk. Cut line: if the final render does not work by Nov 29, ship the preview shader at a higher step count with the coarse-to-fine reveal.

## Architecture

```mermaid
stateDiagram-v2
  [*] --> preview
  preview --> rendering: startFinalRender()
  rendering --> result: all samples done
  rendering --> preview: cancel() / Esc
  result --> preview: showPreview()
  result --> rendering: startFinalRender()
```

```mermaid
flowchart LR
  S["Scene<br/>setScene()"] --> U["Uniform table<br/>(TS)"]
  H["Heightmap Float32Array<br/>setHeightmap / updateHeightmap"] --> TX["R32F texture 256²<br/>texSubImage2D patches"]
  U --> FS["Ray-march fragment shader<br/>(one source)"]
  TX --> FS
  FS -- "preview: 1 sample, low steps" --> C["Canvas<br/>(preview scale, upscaled)"]
  FS -- "final: tiles, jittered samples" --> ACC["Float accumulation buffer<br/>1280 x 720"]
  ACC --> DSP["Display pass<br/>average, sRGB, letterbox"] --> C
  ACC --> RB["Readback → PNG Blob"]
```

## Components and Interfaces

```ts
export class CairnRenderer {
  static isSupported(): boolean;
  constructor(canvas: HTMLCanvasElement);            // throws a human-readable Error without WebGL2
  readonly mode: 'preview' | 'rendering' | 'result';
  setHeightmap(h: Float32Array): void;                // full upload
  updateHeightmap(h: Float32Array, rect: DirtyRect): void; // patch upload (texSubImage2D)
  setScene(scene: Scene): void;                       // cheap; call on every change
  setBrushCursor(c: { u: number; v: number; radius: number; mode: BrushMode } | null): void;
  setPreviewScale(scale: number): void;               // 0.25 to 1
  resize(): void;
  getFrameFit(): FrameFit;                            // the final frame's rect in the canvas (CSS px) + fovScale
  renderPreview(opts?: { scale?: number }): void;     // no-op unless mode === 'preview'; scale overrides for one frame
  startFinalRender(opts?: FinalRenderOptions): RenderJob;
  showPreview(): void;
  getStats(): { previewMs: number };
  dispose(): void;
}
export interface FinalRenderOptions { width?: number; height?: number; samples?: number; onProgress?: (p: RenderProgress) => void; timeBudgetMs?: number }
export interface RenderProgress { stage: 'coarse' | 'medium' | 'full' | 'refine' | 'done' | 'cancelled'; progress: number; samples: number; targetSamples: number; elapsedMs: number }
export interface RenderJob { readonly done: Promise<RenderResult | null>; cancel(): void }
export interface RenderResult { width: number; height: number; samples: number; elapsedMs: number; toBlob(): Promise<Blob> }
```

Defaults come from `src/scene/constants.ts`: `FINAL_RENDER_WIDTH` 1280, `FINAL_RENDER_HEIGHT` 720, `FINAL_RENDER_SAMPLES` 32. `FinalRenderOptions.timeBudgetMs` (default 18 000 ms of active render time, so hidden-tab time does not count) bounds the job: refinement samples that would not fit are dropped and the result reports the samples it reached.

### Programs

- **Scene program** (the one shared ray-march shader, see `.kiro/steering/shaders.md`), assembled in `src/render/shaders.ts` from the chunks in `src/render/shaders/` (`common`, `terrain`, `material`, `sky`, `shade`, `main`), with the step limits as `PREVIEW_QUALITY` and `FINAL_QUALITY` side by side. A full-screen triangle; the fragment shader rebuilds the camera ray with the `screenRay` convention, marches the heightfield with steps that grow with distance and height above the surface, refines the hit by bisection, computes the normal from the heightmap, blends the material, marches a soft shadow ray towards the sun, handles the water plane and its single reflected ray, and applies haze. Uniforms carry the step budget, the sample jitter and the tile's place in the full frame, so a tile renders exactly the pixels it would in a whole-frame draw.
- **Display programs** (`blocks.frag`, `composite.frag`). Show the coarse passes with nearest-neighbour upscaling, which is what makes the 16 px and 4 px blocks visible, and the accumulation buffer divided by its sample count, converted to sRGB (with a ±1 LSB triangular dither, so smooth gradients do not band) and drawn into the frame rect of `getFrameFit()`. They only display; they never shade.

### Preview

- Draws into the canvas at `previewScale` × device pixels (default scale tuned for 30 fps on the integrated GPU), then upscales.
- `renderPreview()` is called by the app's `requestAnimationFrame` loop only when something changed or the pointer is interacting. Frame time is smoothed into `getStats().previewMs`.
- **Framing.** The final image is always 16:9 (1280 x 720) with the camera's vertical fov. The preview renders the whole canvas with `tanHalfFov × fovScale`, where `frameFit(canvasW, canvasH, 1280/720)` gives the largest centred 16:9 rect and `fovScale = canvasH / rect.h`, so that rect shows exactly what the final render shows and the rest of the canvas shows more of the same world around it. The app draws guides on the rect, and the render and result views fill exactly that rect, so pressing Render never jumps.

### Quality constants

`PREVIEW_QUALITY` and `FINAL_QUALITY` in `src/render/shaders.ts`, injected as `#define`s:

| Constant | Preview | Final |
| --- | --- | --- |
| Primary march steps, step factor, min step | 200, 0.28, 0.0016 | 520, 0.2, 0.0008 |
| Bisection refinement steps | 5 | 8 |
| Max horizontal advance per step (`marchCap`, texels) | 1.25 | 1.25 (plus a hashed start offset per sample) |
| Shadow steps, near-receiver step cap (`shadowCap`) | 22, 0.03 | 72, 0.016 |
| Water shadow steps, AO taps | 12, 4 | 40, 10 |
| Reflection steps, step factor, min step | 36, 0.6, 0.008 | 120, 0.42, 0.003 |
| Cloud octaves, bump octaves | 4, 2 | 6, 4 (bump slope normalised so both tilt alike) |

Measured on the AMD integrated GPU (Nov 28): preview 120-135 fps at 1440 x 900 on render-test `#bench` (7.4-8.3 ms per frame) and 59.8 fps (the display's rate) while orbiting in the app; the default scene's 1280 x 720 final render in 3.9-4.1 s with all 32 samples. Compiling the preview program blocks for about 1.4 s on this GPU; the final program compiles in the background (`KHR_parallel_shader_compile`) while the preview runs.

**Atmosphere (ground fog and the cloud controls, Nov 29).** The only new GLSL is `groundFog` and `applyAtmosphere` in `sky.glsl`, called once for the eye ray and once for the water reflection in `renderScene` (no new call site of `shadeGround`, `skyColor`, `cloudLayer` or `marchTerrain`); the cloud controls change only the `uCloud` values built on the CPU. Measured on the same GPU, alternating the pre-atmosphere shaders (HEAD) and the new ones in one session, while the machine was shared with other work (so single runs vary by up to 3x; medians and best runs are quoted):

| Measurement | Before (HEAD) | After, default atmosphere | After, maximum (`sky=storm&cover=1&cloudh=1&fog=1&fogh=1`) |
| --- | --- | --- | --- |
| Preview `#bench`, 1440 x 900, ms per frame (median, best of 7) | 8.2, 7.6 | 9.3, 7.3 | 9.2, 7.6 (worst 16.5, still 60 fps) |
| Final 1280 x 720 `#final&w=1280&h=720`, all runs 32 samples | 3.6-5.0 s | 3.4-4.9 s | 3.4-3.6 s |
| `#compile` preview / final program, ms (median of 8) | 1794 / 2173 | 1731 / 1935 | same program |
| First lit frame, built app (4 fresh profiles each; cold, then 2 reloads warm), final build with the Air page | cold 2.2-2.4 s, warm 0.16-1.18 s | cold 2.3-3.2 s, warm 0.16-0.90 s | n/a |

With the atmosphere at its default every render-test preview and every 1280 x 720 final is pixel-identical to HEAD (default scene, each sky preset with its suggested sun and haze, Archipelago at dusk, a low camera over the water).

After the verification fixes (Nov 29: `OVERCAST_COVER` 1.35 and `overcastLight` in `uniforms.ts`; no GLSL change, so the compile and first-lit-frame figures above stand), re-measured in the same alternating way on a busier machine (HEAD's own default also slowed, to a median of 11.1 ms): `#bench` medians of 5 runs, default 12.3 ms (HEAD 11.1), maximum 12.2 ms, Clear at Clouds 100 % 12.3 ms, every run 16 ms or less; 1280 x 720 finals with all 32 samples, default 3.7-4.4 s (HEAD 3.5-3.7 s) and maximum 3.8-4.1 s after a cold first run of about 8 s on both. The default renders are again pixel-identical to HEAD.

### Render job scheduler

1. Freeze: copy the scene uniforms and upload the current heightmap; later `setScene` calls affect only the preview.
2. `coarse`: render the whole frame at 1/16 linear resolution (80 x 45) in one or a few tiles; display it.
3. `medium`: 1/4 resolution (320 x 180), tiled; display after each batch.
4. `full`: full resolution, tiled, sample 1 with a centred offset, written into the accumulation buffer.
5. `refine`: samples 2 to N, each a whole-frame pass split into tiles, with a deterministic sub-pixel jitter (`uJitter`), averaged into the float accumulation buffer.
6. `done`: read back once, resolve `done` with a `RenderResult` whose `toBlob()` encodes a PNG.

Tiles are drawn in scanline order from the top of the image down. Each animation frame draws as many tiles as the GPU absorbed in the previous frame (a fence sync tells), so frames stay short on slow GPUs and the job finishes quickly on fast ones. The low-resolution passes are paced to a minimum duration so the coarse-to-fine sweep reads on screen even on a fast GPU; refinement stops early rather than overrun the time budget (`timeBudgetMs`, 18 s by default). The budget counts active render time: time while the page is hidden is not counted, and a stalled gap between frames counts at most 250 ms. The sample target is re-planned only from a settled cost measurement, and progress never goes backwards. `cancel()` sets a flag checked before each tile; the job then reports `cancelled`, resolves `null` and returns the canvas to the preview.

### Readback

Resolve the accumulation into an `RGBA8` sRGB target once, `readPixels`, flip rows (GL's origin is bottom-left) and encode a PNG of the job size; `toBlob()` encodes lazily and caches the blob.

## Data Models

- The renderer stores no scene state of its own beyond the uniform table built in `setScene` and the frozen copy held by a running job.
- Heightmap texture: 256 x 256, row 0 uploaded first (texture `t = v`), linear filtering. `R32F` when `OES_texture_float_linear` is present, else `R16F`, which core WebGL2 can filter.
- Accumulation: `RGBA16F` when `EXT_color_buffer_float` is present, else an `RGBA8` fallback.
- Preview and final programs are compiled from the same `sceneFragmentSource`, with `PREVIEW_QUALITY` or `FINAL_QUALITY` injected as constants.

## Error Handling

- No WebGL2: `isSupported()` is false and the constructor throws an `Error` whose message the app shows as-is.
- Compile or link failure: `console.error` with the program name and info log; the page sets `window.__cairn = { ready: false, error }`. The smoke test and the shader-smoke hook surface this.
- Context loss: listen for `webglcontextlost`. A running job is cancelled and the canvas returns to the preview on restore; a finished result is kept (its pixels are already in memory) and shown again, letterboxed, on restore.
- Every shader output is finite (see the steering file), so one bad pixel cannot poison the accumulation.

## Testing Strategy

The renderer needs a GPU, so most checks run through the smoke test on the real integrated GPU; the pure helpers are unit-tested in Node.

| Check | Where | What |
| --- | --- | --- |
| Tile plans | `src/render/finalJob.test.ts` | Each pass's tiles stay inside their target and cover every pixel exactly once (coarse and medium once, the full frame once per sample) |
| Jitter | `src/render/render.test.ts` | Sample offsets start at the pixel centre, stay inside the pixel and are deterministic for a given sample index |
| Helpers | `src/render/render.test.ts` | Half-float packing of heights, shader assembly maps lines back to their chunks, finite uniforms for every sky, material, sun and haze |
| Letterbox and framing | `src/scene/math.test.ts` | `frameFit` is the largest centred rect of the frame's aspect in any viewport; a ray through a point of that rect in the widened preview equals the final render's ray there |
| Scheduling | `src/render/finalJob.test.ts` | Against a simulated GPU: progress never goes back, hidden-tab time is not counted, slow GPUs get one target cut |
| Shader compiles | `npm run smoke -- --page render-test.html --out shots/preview.png` | No console errors; the screenshot shows lit terrain and sky |
| Final render | `npm run smoke -- --page "render-test.html#final" --out shots/final.png` | Coarse to fine completes; elapsed time reported |
| Preview budget | smoke test with `--eval` reading `getStats().previewMs` | Under 33 ms at the default preview scale on the integrated GPU |
| Final budget | 1280 x 720, 32 samples, timed on the integrated GPU | Under 20 s (measured 3.9 s on an AMD integrated GPU) |
| Cancel | `npm run e2e` | Cancel mid-render and `Esc` return to a live preview; `done` resolves `null` |
| In the app | `npm run e2e` | A 1280 x 720 render passes coarse, medium and full and finishes under 20 s; the PNG is 1280 x 720 and not blank; the render lands on the preview's frame guides within 2 px on desktop and phone |
| Context loss | `npm run smoke -- --page "render-test.html#lose"` | The renderer survives losing and restoring the context, and draws again |
