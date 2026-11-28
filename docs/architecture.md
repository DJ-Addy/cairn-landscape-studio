# Cairn architecture and module contracts

Cairn is a static web app (TypeScript, Vite, React, WebGL2) with no backend. Its renderer is a
heightfield ray marcher in one fragment shader, used both for the live preview (fewer steps,
one sample) and for the progressive final render (more steps, jittered samples), so the
preview and the final frame cannot drift apart.

This file is the contract between modules. The shared types and maths live in code and are
the source of truth:

- `src/scene/types.ts`: the `Scene` model and id unions
- `src/scene/constants.ts`: world dimensions and value ranges
- `src/scene/math.ts`: vectors, `cameraBasis`, `screenRay`, `sunDirection`, texel/world mapping

Do not change those three files casually. If a change is unavoidable, keep it backwards
compatible and say so in your report.

## World conventions

- Heightmap: `Float32Array` of `HEIGHTMAP_SIZE²` (256 x 256) values in [0, 1].
  Index of texel (x, y) is `y * 256 + x`. x runs along world +x, y along world +z.
- Terrain covers world x, z in [-1, 1]. World height y = h · `HEIGHT_SCALE` (0.42).
- Texel centre (x, y) ↔ uv ((x + 0.5)/256, (y + 0.5)/256) ↔ world ((2u - 1), (2v - 1)).
  The GL texture is uploaded row 0 first, so texture coordinate t = v.
- Sun direction (towards the sun) = (sin az · cos el, sin el, cos az · cos el), degrees.
- Orbit camera: target (0, `CAMERA_TARGET_Y`, 0); position = target + d · (sin yaw · cos pitch,
  sin pitch, cos yaw · cos pitch). Ray for ndc (x, y) in [-1, 1]:
  `normalize(forward + right·x·t·aspect + up·y·t)` with `t = tanHalfFov` for landscape frames
  and `t = tanHalfFov / aspect` for portrait ones (aspect < 1), so `fov` is the vertical field of
  view of a landscape frame and the horizontal one of a portrait frame (a phone); see `screenRay`.
- Slope is `1 - normal.y`, in [0, 1] (0 = flat, 1 = vertical).

## Modules and their public APIs

### `src/terrain/` (terrain generator, brush, picking)

```ts
// presets.ts
export interface TerrainPresetDef { id: TerrainPresetId; label: string; description: string; /* noise recipe … */ }
export const TERRAIN_PRESETS: Record<TerrainPresetId, TerrainPresetDef>;

// generate.ts: pure and deterministic, no Math.random, no globals
export function generateBase(seed: number, preset: TerrainPresetId): Float32Array; // 256², values in [0, 1]

// brush.ts: mutates h in place, every value stays in [0, 1]
export function applyDab(h: Float32Array, mode: BrushMode, cx: number, cy: number, radius: number, strength: number): DirtyRect;
export function applyStroke(h: Float32Array, stroke: BrushStroke): DirtyRect | null; // dabs in point order
export function dabSpacing(radius: number): number; // min texel distance between recorded dab centres
export function unionRect(a: DirtyRect | null, b: DirtyRect | null): DirtyRect | null;

// heightfield.ts
export function buildHeightmap(terrain: TerrainState): Float32Array; // generateBase + every stroke in order
export function sampleHeight(h: Float32Array, u: number, v: number): number; // bilinear, uv clamped
export function randomSeed(): number; // uint32 from Math.random (UI only, never inside generation)

// pick.ts: CPU ray vs heightfield, for placing the brush under the cursor
export interface TerrainHit { u: number; v: number; texelX: number; texelY: number; position: Vec3 }
export function pickTerrain(h: Float32Array, origin: Vec3, dir: Vec3): TerrainHit | null;

// index.ts re-exports all of the above
```

Live sculpting and replay must agree: a stroke is recorded as the list of dab centres actually
applied while dragging, and `applyStroke` replays exactly those dabs in order.

### `src/scene/` (defaults, validation, share links, store)

```ts
// defaults.ts
export const DEFAULT_SCENE: Scene; // the scene a first-time visitor sees: already lit, already pretty

// validate.ts: never throws
export function normalizeScene(input: unknown): Scene; // fills gaps from DEFAULT_SCENE, clamps ranges,
// wraps angles into [0, 360), rounds quantized fields (stroke points/radius to integers, strength to 0.01),
// drops malformed strokes, caps total stroke points at 60 000
export function scenesEqual(a: Scene, b: Scene): boolean;

// serialize.ts: JSON → fflate deflate → base64url, inside the URL hash as #scene=…
export function encodeScene(scene: Scene): string;
export function decodeScene(encoded: string): Scene | null; // null for garbage; result is normalized
export function sceneToUrl(scene: Scene, base?: string): string; // base defaults to location.href without hash
export function sceneFromLocation(loc?: { hash: string }): Scene | null;

// store.ts: tiny external store (useSyncExternalStore), immutable updates, undo/redo
export function getScene(): Scene;
export function subscribe(listener: () => void): () => void;
export function useScene(): Scene;
export function useSceneSelector<T>(selector: (s: Scene) => T): T;
export interface UpdateOptions { history?: 'push' | 'skip'; coalesceKey?: string }
export function updateScene(recipe: (s: Scene) => Scene, opts?: UpdateOptions): void;
// coalesceKey: consecutive updates with the same key within 800 ms merge into one undo entry (slider drags)
export function setScene(scene: Scene, opts?: UpdateOptions): void;
export function undo(): void;
export function redo(): void;
export function useHistory(): { canUndo: boolean; canRedo: boolean };
export function initialScene(): Scene; // sceneFromLocation() ?? DEFAULT_SCENE
```

Round-trip law (property-tested): for every normalized scene `s`, `decodeScene(encodeScene(s))`
deep-equals `s`.

### `src/sky/`, `src/materials/`, `src/render/` (the look and the renderer)

```ts
// sky/presets.ts
export interface SkyPresetDef {
  id: SkyPresetId; label: string;
  swatch: string;                      // CSS background for a small dome tile in the UI
  suggested: { sun: SunState; haze: number }; // applied when the user picks the preset
  framed?: boolean;                    // the light is composed to sit inside the frame (blood moon)
  /* shader params: zenith/horizon colours, sun colour and size, ambient, haze colour … */
}
// `suggested.sun` is composed for the default camera. The app (src/app/skySun.ts) keeps its
// azimuth at the same offset from the current camera yaw, and lowers a framed light as the
// camera tilts down, so a preset looks composed from any view.
export const SKY_PRESETS: Record<SkyPresetId, SkyPresetDef>;

// materials/materials.ts
export interface MaterialDef {
  id: MaterialId; label: string;
  swatch: string;                      // CSS background that reads as a shaded sphere in the UI
  /* four layers (colours, roughness …) + blend thresholds used by blend.ts and the shader */
}
export const MATERIALS: Record<MaterialId, MaterialDef>;

// materials/blend.ts: CPU mirror of the GLSL blend, line for line
export function blendWeights(height: number, slope: number, id: MaterialId): [number, number, number, number];
// every weight ≥ 0 and they sum to 1 (±1e-6) for any input, including out-of-range input (clamped)

// render/renderer.ts
export class CairnRenderer {
  static isSupported(): boolean;
  constructor(canvas: HTMLCanvasElement); // throws Error with a human-readable message without WebGL2
  readonly mode: 'preview' | 'rendering' | 'result';
  setHeightmap(h: Float32Array): void;                     // full upload
  updateHeightmap(h: Float32Array, rect: DirtyRect): void; // patch upload (texSubImage2D)
  setScene(scene: Scene): void;                            // cheap; call on every change
  setBrushCursor(c: { u: number; v: number; radius: number /* texels */; mode: BrushMode } | null): void;
  setPreviewScale(scale: number): void;                    // 0.25 to 1, fraction of device pixels
  resize(): void;                                          // canvas client size × devicePixelRatio
  renderPreview(opts?: { scale?: number }): void;          // draw one preview frame; no-op unless mode === 'preview'
                                                           // opts.scale overrides the scale for this frame (untimed)
  startFinalRender(opts?: FinalRenderOptions): RenderJob;  // mode → 'rendering', then 'result'
  showPreview(): void;                                     // leave the render view, mode → 'preview'
  getStats(): { previewMs: number };
  dispose(): void;
}
export interface FinalRenderOptions { width?: number; height?: number; samples?: number; onProgress?: (p: RenderProgress) => void }
export interface RenderProgress {
  stage: 'coarse' | 'medium' | 'full' | 'refine' | 'done' | 'cancelled';
  progress: number;      // 0..1 over the whole job
  samples: number; targetSamples: number; elapsedMs: number;
}
export interface RenderJob { readonly done: Promise<RenderResult | null>; cancel(): void } // null when cancelled
export interface RenderResult { width: number; height: number; samples: number; elapsedMs: number; toBlob(): Promise<Blob> } // PNG
```

While `mode` is `rendering` or `result`, the canvas shows the render letterboxed to the job's
aspect ratio, and the job advances itself with `requestAnimationFrame` in small tiles, so the
interface stays responsive and Cancel works. Cancel returns to `preview`.

Final render pipeline: freeze the scene, upload the heightmap; draw in tiles at 1/16 linear
resolution (16 px blocks), then 1/4 (4 px blocks), then full; then add jittered samples per
pixel into a float accumulation buffer until the sample target is met; read back and offer PNG.

### `src/ui/` (presentational components, styles, icons)

Components take props and callbacks; they do not import the renderer. Dev-only `ui-lab.html`
renders every component with mock data for visual checks.

### `src/app/`, `src/main.tsx`, `src/export/` (wiring)

- Boot: `initialScene()` → store; create `CairnRenderer` on the viewport canvas; build the
  heightmap; first preview frame; then `window.__cairn = { ready: true }`.
  Without WebGL2: a friendly message and `window.__cairn = { ready: false, error }`.
- Preview loop: `requestAnimationFrame`; render only when something changed (scene, heightmap,
  camera drag, resize, brush cursor), plus continuously while the pointer is interacting. Once
  the view has been still for 160 ms with no button held, draw one frame at full resolution
  (`renderPreview({ scale: 1 })`), so the resting image is sharp at any preview scale.
- Presets: picking a terrain preset also sets the camera pitch and distance from
  `PRESET_VIEWS` (src/app/presetViews.ts; yaw kept), in the same undo step. Reset view returns
  to the default yaw and fov with the current preset's framing.
- Terrain sync: keep one live `Float32Array`. When `terrain.seed` or `terrain.preset` change, or
  the stroke list changes in a way that is not "append the stroke we just drew" (undo, redo,
  loading a link), rebuild with `buildHeightmap` and `setHeightmap`. While dragging a sculpt
  tool: `pickTerrain` → `applyDab` on the live map → `updateHeightmap(h, rect)` → preview this
  frame. On pointer up, append the recorded stroke with `updateScene` (one undo entry), and mark
  it as already applied so it is not rebuilt.
- Export: `RenderResult.toBlob()` → download `cairn-<seed>.png`. Share: `sceneToUrl` → clipboard,
  and the page also reads `#scene=` on load.

## Dev pages and the smoke test

- `index.html`: the app. `render-test.html`: renderer look-dev page (renders a scene preview and,
  with `#final`, a small final render). `ui-lab.html`: component gallery with mock data.
  Only `index.html` is part of the production build.
- Every page sets `window.__cairn = { ready: true, ... }` when it has drawn, or `{ error }`.
  The app adds functions for tests: `scene()`, `status()`, `previewMs()`, `heights()` (a
  checksum of the live heightmap) and `frames()` (preview frames drawn).
- `node scripts/e2e.mjs [--shots]` drives the PRD's core flow through the real interface with
  the `data-testid`s (see the header comment) and exits non-zero on any failed check.
- `node scripts/smoke.mjs --page <path> --out shots/<name>.png [--eval <js>]` starts Vite,
  opens the page in headless Chrome on the real GPU, waits for `__cairn.ready`, fails on console
  errors (shader compile errors), and saves a screenshot you can open and look at.

## Budgets

- Live preview: 30 fps or better on an integrated GPU at the default preview scale.
- Final render: 1280 x 720 with shadows, haze and reflections, coarse to fine, in under 20 s.
- Terrain generation: under 50 ms for 256²; a brush dab and its patch upload well under 4 ms.
- Production bundle: under 400 kB of JS gzipped, no external network requests at runtime.

## Originality guardrails

Cairn is an original homage to classic 1990s landscape software. No "Bryce" anywhere in the
product name, logo or interface. No copied icons, textures, presets, sample scenes or
screenshots. Credit the inspiration only in the README and the submission text, in plain words.
