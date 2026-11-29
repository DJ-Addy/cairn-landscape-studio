# Cairn architecture and module contracts

Cairn is a static web app (TypeScript, Vite, React, WebGL2) with no backend. Its renderer is a
heightfield ray marcher in one fragment shader, used both for the live preview (fewer steps,
one sample) and for the progressive final render (more steps, jittered samples), so the
preview and the final frame cannot drift apart.

This file is the contract between modules. The shared types and maths live in code and are
the source of truth:

- `src/scene/types.ts`: the `Scene` model and id unions
- `src/scene/constants.ts`: world dimensions and value ranges
- `src/scene/math.ts`: vectors, `cameraBasis`, `frameFit`, `screenRay`, `sunDirection`, texel/world mapping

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
  `normalize(forward + right·x·t·aspect + up·y·t)` with `t = tanHalfFov · fovScale`. `fov` is the
  vertical field of view of the final 1280 x 720 frame at every aspect. The final render uses
  `fovScale = 1`; the live preview uses `frameFit(viewW, viewH, 1280/720).fovScale`, so the
  centred 16:9 rect inside the preview shows exactly what the final render shows, and a wider,
  taller or portrait viewport just shows more around it (see `frameFit` and `screenRay`).
- Slope is `1 - normal.y`, in [0, 1] (0 = flat, 1 = vertical).

## Modules and their public APIs

### `src/terrain/` (terrain generator, brush, picking)

```ts
// presets.ts
export interface TerrainPresetDef {
  id: TerrainPresetId; label: string; description: string;
  edge: number;    // soft border width (fraction of the map) over which heights ease down to 0
  relief: number;  // highest point in heightmap units: 1 for most presets, 0.18 for Dunes (a low sand sea)
  talus?: number;  // steepest world rise over run; crests slump to it (Dunes: 0.55, sand's angle of repose)
  /* noise recipe … */
}
export const TERRAIN_PRESETS: Record<TerrainPresetId, TerrainPresetDef>;

// generate.ts: pure and deterministic, no Math.random, no globals
export function generateBase(seed: number, preset: TerrainPresetId): Float32Array; // 256², values in [0, relief]

// brush.ts: mutates h in place, every value stays in [0, 1]
export function applyDab(h: Float32Array, mode: BrushMode, cx: number, cy: number, radius: number, strength: number): DirtyRect;
export function applyStroke(h: Float32Array, stroke: BrushStroke): DirtyRect | null; // dabs in point order
export function dabSpacing(radius: number): number; // min texel distance between recorded dab centres
export function unionRect(a: DirtyRect | null, b: DirtyRect | null): DirtyRect | null;
export function dabWork(mode: BrushMode, radius: number): number; // replay cost of one dab (units of one raise texel update)
export function strokeWork(stroke: BrushStroke): number;           // dabWork × dab count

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
export const DEFAULT_ATMOSPHERE: AtmosphereState; // { clouds: { coverage: 0.5, altitude: 0.5 }, fog: { density: 0, height: 0.3 } }:
// neutral (each sky preset's own cloud deck, no ground fog); DEFAULT_SCENE.sky.atmosphere is this

// validate.ts: never throws
export function normalizeScene(input: unknown): Scene; // fills gaps from DEFAULT_SCENE, clamps ranges
// (water level to [WATER_LEVEL_MIN, WATER_LEVEL_MAX] = [0.02, 0.8]), wraps angles into [0, 360),
// rounds quantized fields (stroke points/radius to integers, strength to 0.01), drops malformed
// strokes, and keeps the newest strokes that fit both caps below (capStrokes); sky.atmosphere is
// filled field by field from DEFAULT_ATMOSPHERE (older links have none), clamped to [0, 1] and
// snapped to the 0.001 grid
export function isDefaultAtmosphere(a: AtmosphereState): boolean; // all four values at the default
export const MAX_STROKE_POINTS = 60_000;     // dab centres across all strokes (bounds link size)
export const MAX_STROKE_WORK = 20_000_000;   // strokeWork across all strokes (bounds replay time, ~100 ms)
export function capStrokes(strokes: readonly BrushStroke[]): BrushStroke[];
export function scenesEqual(a: Scene, b: Scene): boolean;

// serialize.ts: #scene=base64url(deflateRaw(JSON, LINK_DICTIONARY))
export function encodeScene(scene: Scene): string; // the JSON leaves out every newer block that holds its
// default (today sky.atmosphere), so such a scene keeps exactly the payload it had before the block
// existed; decodeScene's normalizeScene fills it back in
export function decodeScene(encoded: string): Scene | null; // null for garbage; result is normalized.
// Characters outside the base64url alphabet at either end (the '.', ')', '>', quotes and spaces
// chat apps glue onto links) are ignored; a payload character is never dropped.
export function sceneToUrl(scene: Scene, base?: string): string; // base defaults to location.href without hash
export type SceneLink = { status: 'none' } | { status: 'ok'; scene: Scene } | { status: 'invalid'; reason: string };
export function readSceneLink(loc?: { hash: string }): SceneLink; // 'none' when there is no scene= param; never throws
export function sceneFromLocation(loc?: { hash: string }): Scene | null; // readSceneLink, 'ok' only

// store.ts: tiny external store (useSyncExternalStore), immutable updates, undo/redo
export function getScene(): Scene;
export function subscribe(listener: () => void): () => void;
export function useScene(): Scene;
export function useSceneSelector<T>(selector: (s: Scene) => T): T;
export interface UpdateOptions { history?: 'push' | 'skip'; coalesceKey?: string }
export function updateScene(recipe: (s: Scene) => Scene, opts?: UpdateOptions): void;
// coalesceKey: consecutive updates with the same key, each within 800 ms of the last, merge into one
// undo entry until endCoalesce() closes the group. An update that changes only the camera never
// records history; camera moves use { history: 'skip' }, which leaves an open group open.
export function setScene(scene: Scene, opts?: UpdateOptions): void;
export function endCoalesce(): void; // the UI calls it when a drag or slider gesture ends
export function undo(): void; // restores everything but the camera, which keeps its live value
export function redo(): void; // likewise; entries that would differ only in camera are skipped
export function useHistory(): { canUndo: boolean; canRedo: boolean };
export function initialScene(): Scene; // sceneFromLocation() ?? DEFAULT_SCENE
export function listenForSceneLinks(onInvalid?: () => void): () => void; // a #scene= link pasted into an
// open tab loads as one undo entry; an unreadable one keeps the scene and calls onInvalid
```

Round-trip law (property-tested): for every normalized scene `s`, `decodeScene(encodeScene(s))`
deep-equals `s`.

Link compatibility: `LINK_DICTIONARY` in serialize.ts is the preset dictionary for deflate and
is frozen. Editing one byte of it breaks every link already shared, so it is never changed;
`GOLDEN_PAYLOAD` in serialize.test.ts pins it. Payloads deflated without the dictionary still
decode. While editing, src/app/urlSync.ts rewrites the address bar's #scene= with
`history.replaceState` 700 ms after the last change, so the URL always reopens the open scene.

### `src/sky/`, `src/materials/`, `src/render/` (the look and the renderer)

```ts
// sky/presets.ts
export interface SkyPresetDef {
  id: SkyPresetId; label: string;
  swatch: string;                      // CSS background for a small dome tile in the UI
  suggested: { sun: SunState; haze: number; atmosphere: AtmosphereState }; // applied together, one undo step, when the user picks the preset
  framed?: boolean;                    // the light is composed to sit inside the frame (blood moon)
  /* shader params: zenith/horizon colours, sun colour and size, ambient, haze colour … */
}
// `suggested.sun` is composed for the default camera. Picking a preset applies its sun, haze and
// atmosphere in one scene update (withSkyPreset in src/app/skySun.ts). The app keeps its
// azimuth at the same offset from the current camera yaw, and lowers a framed light as the
// camera tilts down, so a preset looks composed from any view. The sky dome control
// (src/ui/SkyDome.tsx, src/ui/domeMath.ts) is drawn heading-up from the camera; its labels and
// readout use the compass bearing, bearing = -azimuth (mod 360), so N, E, S, W run clockwise
// seen from above. Only the labels follow the bearing; the scene stores the azimuth.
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
  getFrameFit(): FrameFit;                                 // the 1280 x 720 frame's rect in CSS px relative to
                                                           // the canvas, and the fovScale the preview renders with
  renderPreview(opts?: { scale?: number }): void;          // draw one preview frame; no-op unless mode === 'preview'
                                                           // opts.scale overrides the scale for this frame (untimed)
  startFinalRender(opts?: FinalRenderOptions): RenderJob;  // mode → 'rendering', then 'result'
  showPreview(): void;                                     // leave the render view, mode → 'preview'
  getStats(): { previewMs: number };
  dispose(): void;
}
export interface FinalRenderOptions {
  width?: number; height?: number; samples?: number; onProgress?: (p: RenderProgress) => void;
  timeBudgetMs?: number; // default 18 000: refinement samples that would not fit are dropped
}
export interface RenderProgress {
  stage: 'coarse' | 'medium' | 'full' | 'refine' | 'done' | 'cancelled';
  progress: number;      // 0..1 over the whole job, never decreases
  samples: number; targetSamples: number;
  elapsedMs: number;     // active render time: time in a hidden tab is not counted, and a stalled
                         // gap between frames counts at most 250 ms
}
export interface RenderJob { readonly done: Promise<RenderResult | null>; cancel(): void } // null when cancelled
export interface RenderResult { width: number; height: number; samples: number; elapsedMs: number; toBlob(): Promise<Blob> } // PNG
```

While `mode` is `rendering` or `result`, the canvas shows the render in exactly the frame rect
the preview marks (`getFrameFit()`, no margin), so pressing Render keeps the subject the same
size in the same place. The job advances itself with `requestAnimationFrame` in small tiles, so
the interface stays responsive and Cancel works. Cancel returns to `preview`. A WebGL context
loss mid-render cancels to the preview; one while a result is shown keeps the result and shows
the kept frame again on restore.

Atmosphere: the Clouds and Cloud height values are turned into the deck's cover and projection
scale on the CPU (`effectiveCloudCover`, `cloudAltitudeScale` in src/render/uniforms.ts) and
travel in the existing `uCloud`; Clouds at 100 % is a closed sheet (`OVERCAST_COVER` 1.35), and
past the preset's own deck `overcastLight` dims the direct sun and its bounce and raises the sky
light (exactly 1 at or below 0.5, so old links keep their light); ground fog is `uGroundFog`
(density, top of the layer in world y, on the water level's scale). In the shader, `applyAtmosphere` (sky.glsl: ground fog, then aerial haze) is the one place
either is applied, called once for the eye ray whatever it met (terrain, water surface or sky)
and once for the water reflection, so any new surface gets both by leaving through the same call.

Quality settings (src/render/shaders.ts) are shared by both programs: `PREVIEW_QUALITY` and
`FINAL_QUALITY` differ only in step counts, octaves and shadow precision. Both cap the march's
horizontal advance per step at `marchCap` (1.25 texels), so thin spires are never stepped over
and the preview predicts the final; the final also jitters each sample's march start.

Final render pipeline: freeze the scene, upload the heightmap; draw in tiles at 1/16 linear
resolution (16 px blocks), then 1/4 (4 px blocks), then full; then add jittered samples per
pixel into a float accumulation buffer until the sample target is met; read back and offer PNG.

### `src/ui/` (presentational components, styles, icons)

Components take props and callbacks; they do not import the renderer. Dev-only `ui-lab.html`
renders every component with mock data for visual checks.

```ts
// controls.tsx: the racks never grow, so a slab with more controls than fit gets pages
export interface SlabPage<T extends string> { id: T; label: string; hint: string; testId: string; content: ReactNode }
export function PagedSlab<T extends string>(props: {
  title: string; icon: IconName; pages: readonly SlabPage<T>[]; page: T; onPage: (id: T) => void;
  children?: ReactNode; // always in view under the pages
}): JSX.Element;
// A selector switch in the slab head (role tablist) picks the page; every page shares one grid
// cell, so the slot is as tall as the tallest page and switching never moves the panels below.
// In the stacked editor (STACKED_QUERY in useMediaQuery.ts, the same query as studio.css's
// stacked block) all pages show, the switch is not rendered and each page is a named group
// (role group, aria-label), never a tab panel without its tab. Sky & light uses it (Sun: the
// dome; Air: Haze, Clouds, Cloud height, Fog, Fog height, testids sky-tab-sun / sky-tab-air).
```

### `src/app/`, `src/main.tsx`, `src/export/` (wiring)

- Boot: `initialScene()` → store; create `CairnRenderer` on the viewport canvas; build the
  heightmap; first preview frame; then `window.__cairn = { ready: true }`.
  Without WebGL2: a friendly message and `window.__cairn = { ready: false, error }`.
- Preview loop: `requestAnimationFrame`; render only when something changed (scene, heightmap,
  camera drag, resize, brush cursor), plus continuously while the pointer is interacting. Once
  the view has been still for 160 ms with no button held, draw one frame at full resolution
  (`renderPreview({ scale: 1 })`), so the resting image is sharp at any preview scale.
- Sky: `withSkyPreset(scene, id)` (src/app/skySun.ts) applies a sky preset's colours, its
  suggested sun turned with the view, its haze and its clouds and fog in one undo step (a
  preset's fog lowered to the terrain preset's relief, `fogHeightFor`, so Storm over Dunes is
  mist in the troughs); `withAtmosphere(sky, patch)` changes Air slider values, clamped and
  snapped like a link, each slider with its own coalesce key so one drag is one undo step.
- Presets: picking a terrain preset also sets the camera pitch and distance from
  `PRESET_VIEWS` (src/app/presetViews.ts; yaw kept) and the preset's suggested look from
  `PRESET_LOOKS` (Dunes: Sandstone with the water off; other presets keep the current material
  and water), all in one undo step (`withTerrainPreset`). Switching the water on never drowns a
  whole terrain: when the level is at or above the preset's relief (the Dunes sand sea under the
  default sea level), the water comes in at the preset's `waterLevel` (Dunes: 0.08, lagoons in
  the troughs; `withWaterSwitched`). Fog that is on keeps its share of the land across a
  terrain change (`withFogForTerrain` in src/app/skySun.ts). Reset view returns to the default yaw
  and fov with the current preset's framing.
- Camera and undo: camera moves (orbit, wheel, keys, trackball, Reset view) are not undo steps
  (`history: 'skip'`). Slider and sun-dome gestures call `endCoalesce()` when they end, so two
  separate drags are two undo steps.
- Water guard: src/app/waterGuard.ts `keepEyeAboveWater` raises the pitch (and the distance if
  needed) so the eye stays `EYE_WATER_MARGIN` (0.05) above the water, in the same update as any
  water or camera change made from the UI (and as a history-skip follow-up after undo/redo).
- Frame guides: src/ui/FrameGuides.tsx dims the preview outside `getFrameFit()` and marks its
  corners with a "1280 × 720" tag; picking under the cursor passes the same `fovScale` to
  `screenRay`.
- Notices: src/app/toasts.ts is the toast store. src/app/linkNotice.ts shows
  `BAD_LINK_AT_BOOT` when the page opens on an unreadable #scene= link (and clears the hash),
  and `BAD_LINK_PASTED` when one is pasted into an open tab (the scene is kept).
- Sculpt budget: a stroke stops growing once the scene would pass `MAX_STROKE_POINTS` or
  `MAX_STROKE_WORK` (src/app/strokeRecorder.ts `strokeBudget`), with a notice, so a session
  never holds more sculpting than its share link carries.
- Layouts (src/ui/useMediaQuery.ts, src/ui/styles): the phone viewer for a coarse pointer at
  ≤ 940 px wide or ≤ 500 px tall (phones in either orientation); otherwise the editor, stacked
  in one scrolling column at ≤ 900 px wide or ≤ 540 px tall, and in three columns above that.
  The three-column studio tightens in height tiers (890, 760, 700, 620 and 600 px) so every
  control stays on screen without rack scrolling down to 541 px tall, and from 1500 x 1000 up
  the racks widen (zoomed 1.3x from 2200 x 1300).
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
  with `#final`, a small final render; hash options for every scene field, including `cover`,
  `cloudh`, `fog`, `fogh` and `atm=<sky id>` for the atmosphere, are listed in
  src/render/renderTest.ts). `ui-lab.html`: component gallery with mock data.
  Only `index.html` is part of the production build.
- Every page sets `window.__cairn = { ready: true, ... }` when it has drawn, or `{ error }`.
  The app adds functions for tests: `scene()`, `status()`, `previewMs()`, `heights()` (a
  checksum of the live heightmap), `frames()` (preview frames drawn), `frame()` (the
  `getFrameFit()` rect) and `lastToast()` (the text of the latest toast, kept after it fades).
- `node scripts/e2e.mjs [--shots]` (`npm run e2e`) drives the PRD's core flow through the real
  interface with the `data-testid`s (see the header comment), then the review fixes on fresh
  pages (frame guides, undo and the camera, water extremes, Dunes, damaged links, the sculpt
  cap, phone and short or narrow windows) and the atmosphere (Sun and Air pages, fog and cloud
  pixel checks, a fogged link on desktop and phone, both rack pages at six sizes with every slab
  title on one line, the Sky & light accessibility tree on the desktop and stacked): 77 checks,
  non-zero exit on any failure.
- Unit and property tests sit next to their modules (`src/**/*.test.ts`, Node only); the list
  of files and the spec each serves is in `.kiro/steering/structure.md`. The PRD properties:
  P1 `src/scene/serialize.test.ts`, P2 `src/terrain/generate.test.ts`, P3
  `src/terrain/brush.test.ts`, P4 `src/materials/blend.test.ts`.
- `node scripts/smoke.mjs --page <path> --out shots/<name>.png [--eval <js>]` starts Vite,
  opens the page in headless Chrome on the real GPU, waits for `__cairn.ready`, fails on console
  errors (shader compile errors), and saves a screenshot you can open and look at.

## Budgets

Measured on the dev machine's AMD Radeon integrated GPU on Nov 28 (how each is checked is in
`.kiro/steering/tech.md`):

- Live preview: 30 fps or better on an integrated GPU at the default preview scale. Measured
  120-135 fps on `render-test.html#bench` at 1440 x 900, and 59.8 fps (the display's rate)
  while orbiting in the app.
- Final render: 1280 x 720 with shadows, haze and reflections, coarse to fine, in under 20 s.
  Measured 3.9-4.1 s with all 32 samples.
- Terrain generation: under 50 ms for 256² (measured 17-36 ms per preset); a brush dab and its
  patch upload well under 4 ms (measured at most 0.15 ms and 0.6 ms).
- Production bundle: under 400 kB of JS gzipped (measured 131.5 kB; 134.7 kB on Nov 29 with the
  atmosphere), no external network
  requests at runtime (measured: none).

## Originality guardrails

Cairn is an original homage to classic 1990s landscape software. The original program's name
never appears in the product name, logo, interface, page titles, file names or console output
(see `.kiro/steering/product.md`). No copied icons, textures, presets, sample scenes or
screenshots. Credit the inspiration only in the README and the submission text, in plain words.
