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
  renderPreview(): void;                              // no-op unless mode === 'preview'
  startFinalRender(opts?: FinalRenderOptions): RenderJob;
  showPreview(): void;
  getStats(): { previewMs: number };
  dispose(): void;
}
export interface FinalRenderOptions { width?: number; height?: number; samples?: number; onProgress?: (p: RenderProgress) => void }
export interface RenderProgress { stage: 'coarse' | 'medium' | 'full' | 'refine' | 'done' | 'cancelled'; progress: number; samples: number; targetSamples: number; elapsedMs: number }
export interface RenderJob { readonly done: Promise<RenderResult | null>; cancel(): void }
export interface RenderResult { width: number; height: number; samples: number; elapsedMs: number; toBlob(): Promise<Blob> }
```

Defaults come from `src/scene/constants.ts`: `FINAL_RENDER_WIDTH` 1280, `FINAL_RENDER_HEIGHT` 720, `FINAL_RENDER_SAMPLES` 16.

### Programs

- **Scene program** (the one shared ray-march shader, see `.kiro/steering/shaders.md`), assembled in `src/render/shaders.ts` from the chunks in `src/render/shaders/` (`common`, `terrain`, `material`, `sky`, `shade`, `main`), with the step limits as `PREVIEW_QUALITY` and `FINAL_QUALITY` side by side. A full-screen triangle; the fragment shader rebuilds the camera ray with the `screenRay` convention, marches the heightfield with steps that grow with distance and height above the surface, refines the hit by bisection, computes the normal from the heightmap, blends the material, marches a soft shadow ray towards the sun, handles the water plane and its single reflected ray, and applies haze. Uniforms carry the step budget, the sample jitter and the tile's place in the full frame, so a tile renders exactly the pixels it would in a whole-frame draw.
- **Display programs** (`blocks.frag`, `composite.frag`). Show the coarse passes with nearest-neighbour upscaling, which is what makes the 16 px and 4 px blocks visible, and the accumulation buffer divided by its sample count, converted to sRGB and letterboxed to the job's aspect ratio. They only display; they never shade.

### Preview

- Draws into the canvas at `previewScale` × device pixels (default scale tuned for 30 fps on the integrated GPU), then upscales.
- `renderPreview()` is called by the app's `requestAnimationFrame` loop only when something changed or the pointer is interacting. Frame time is smoothed into `getStats().previewMs`.

### Render job scheduler

1. Freeze: copy the scene uniforms and upload the current heightmap; later `setScene` calls affect only the preview.
2. `coarse`: render the whole frame at 1/16 linear resolution (80 x 45) in one or a few tiles; display it.
3. `medium`: 1/4 resolution (320 x 180), tiled; display after each batch.
4. `full`: full resolution, tiled, sample 1 with a centred offset, written into the accumulation buffer.
5. `refine`: samples 2 to N, each a whole-frame pass split into tiles, with a deterministic sub-pixel jitter (`uJitter`), averaged into the float accumulation buffer.
6. `done`: read back once, resolve `done` with a `RenderResult` whose `toBlob()` encodes a PNG.

Tiles are drawn in scanline order from the top of the image down. Each animation frame draws as many tiles as the GPU absorbed in the previous frame (a fence sync tells), so frames stay short on slow GPUs and the job finishes quickly on fast ones. The low-resolution passes are paced to a minimum duration so the coarse-to-fine sweep reads on screen even on a fast GPU; refinement stops early rather than overrun the time budget. `cancel()` sets a flag checked before each tile; the job then reports `cancelled`, resolves `null` and returns the canvas to the preview.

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
- Context loss: listen for `webglcontextlost`, cancel any job, stop drawing, and tell the app so it can show a reload message.
- Every shader output is finite (see the steering file), so one bad pixel cannot poison the accumulation.

## Testing Strategy

The renderer needs a GPU, so most checks run through the smoke test on the real integrated GPU; the pure helpers are unit-tested in Node.

| Check | Where | What |
| --- | --- | --- |
| Tile plans | `src/render/*.test.ts` | For any output size, each pass's tiles cover every pixel exactly once and stay inside the frame |
| Jitter | `src/render/*.test.ts` | Sample offsets lie in [-0.5, 0.5]² and are deterministic for a given sample index |
| Letterbox | `src/render/*.test.ts` | The display rect keeps the job's aspect ratio inside any canvas size |
| Shader compiles | `npm run smoke -- --page render-test.html --out shots/preview.png` | No console errors; the screenshot shows lit terrain and sky |
| Final render | `npm run smoke -- --page "render-test.html#final" --out shots/final.png` | Coarse to fine completes; elapsed time reported |
| Preview budget | smoke test with `--eval` reading `getStats().previewMs` | Under 33 ms at the default preview scale on the integrated GPU |
| Final budget | 1280 x 720, 16 samples, timed on the integrated GPU | Under 20 s |
| Cancel | manual and scripted in the app | Cancel during each stage returns to the preview within one frame; `done` resolves `null` |
